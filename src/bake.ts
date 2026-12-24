import { tagsIn } from "./scope";
import { IndexWaitTimeout, waitForBlockIds, type IndexWaitOptions } from "./index-wait";
import { createUniqueNote } from "./notes";
import { TFile, type App } from "obsidian";
import type { Block, QueryResult, QuerySpec } from "./types";

export const BAKED_FOLDER = "Baked queries";
/** 0.4.0 wrote its IDs with dashes. Without them, `textsBefore` can tell which IDs its scores never saw. */
const newId = (): string => `qq-${crypto.randomUUID().replaceAll("-", "")}`;
/** Validate every range before editing. Edits are applied bottom-up to preserve offsets. */
export function planBlockIds(source: string, blocks: Block[], makeId = newId): { text: string; ids: Map<string, string> } {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const ids = new Map<string, string>();
  const edits: Array<{line: number; insert?: string[]; append?: string}> = [];
  const used = new Set([...source.matchAll(/\^([A-Za-z0-9-]+)\b/g)].map(m=>m[1]));
  const ranges: Block[] = [];
  for (const block of blocks) {
    if (ids.has(block.id)) continue;
    if (block.kind === "heading" || block.kind === "yaml") throw new Error("Headings and frontmatter cannot be saved as passage embeds. Use passage results instead.");
    const overlap = ranges.find(b=>b.lineStart<=block.lineEnd && block.lineStart<=b.lineEnd);
    if (overlap) throw new Error(`Overlapping passages in ${block.path}: lines ${overlap.lineStart}–${overlap.lineEnd} and ${block.lineStart}–${block.lineEnd}. Remove one of them, then save again.`);
    ranges.push(block);
    const start = block.lineStart - 1, end = block.lineEnd - 1;
    if (start < 0 || end >= lines.length || lines.slice(start,end+1).join("\n") !== block.text.replace(/\r\n/g,"\n")) {
      throw new Error(`Source changed: ${block.path}. Refresh the query before saving passages.`);
    }
    const inlineLine = block.kind === "list" ? start : end;
    let id = (block.kind === "paragraph" || block.kind === "list") ? lines[inlineLine].match(/\s\^([A-Za-z0-9-]+)\s*$/)?.[1] : undefined;
    if (!id && block.kind !== "list") {
      let after = end + 1;
      while (after < lines.length && !lines[after].trim()) after++;
      id = lines[after]?.match(/^\^([A-Za-z0-9-]+)\s*$/)?.[1];
    }
    if (!id) {
      id = makeId();
      if (!/^[A-Za-z0-9-]+$/.test(id) || used.has(id)) throw new Error("Could not allocate a unique block ID. Try baking again.");
      used.add(id);
      if (block.kind === "paragraph" || block.kind === "list") edits.push({line:inlineLine,append:` ^${id}`});
      else edits.push({line:end,insert:["",`^${id}`,""]});
    }
    ids.set(block.id,id);
  }
  for (const edit of edits.sort((a,b)=>b.line-a.line)) {
    if (edit.append) lines[edit.line] += edit.append;
    if (edit.insert) lines.splice(edit.line+1,0,...edit.insert);
  }
  return {text:lines.join(eol),ids};
}

export class PendingSave extends Error {
  constructor(readonly retry: () => Promise<TFile>) { super("Obsidian is still indexing source links. Select Retry save to wait again."); }
}

/** The saved note outlives the question's view, so it says itself what Jev did not judge. */
function notJudged({ stats, judgements }: QueryResult): { summary: string; mark: boolean } {
  const missed = stats ? stats.unjudged + stats.skipped - stats.changed : 0, all = stats ? stats.unjudged + stats.skipped + stats.checked : 0;
  const changed = judgements.filter(judgement => judgement.changed).length, since = changed ? `${changed} of the passages below changed after Jev read ${changed === 1 ? "it" : "them"}, and ${changed === 1 ? "is" : "are"} marked “Changed since Jev read it”.\n\n` : "";
  const own = [[true, "in private notes", "Private"], [false, "held back from Jev, because they link to a private note or repeat one", "Held back"]].map(([marked, are, mark]) => {
    const some = judgements.filter(({ kept }) => kept?.marked === marked), read = some.filter(({ readBefore }) => readBefore).length;
    return some.length ? `Of the passages below, ${some.length} ${some.length === 1 ? "is" : "are"} ${are}. Marked “${mark}”, without a score.${read ? ` Jev read ${read} of them for this question before that.` : ""}\n\n` : "";
  }).join("");
  if (!missed) return { summary: since + own, mark: false };
  const local = judgements.filter(judgement => judgement.unjudged).length, mark = local > 0 && local < judgements.length;
  const here = !local ? "None of those is below." : mark ? `${local} of them ${local === 1 ? "is" : "are"} below, marked “Not judged by Jev”.` : "The passages below are local matches.";
  return { summary: `When this was saved, Jev had not judged ${missed} of the ${all} matches for this question. ${here}\n\n${since}${own}`, mark };
}

export async function bakeNote(app: App, result: QueryResult, spec: QuerySpec, queryPath: string, options: IndexWaitOptions = {}): Promise<TFile> {
  if (!result.judgements.length) throw new Error("No passages to save. Open a question and wait for results.");
  const grouped = new Map<string, Block[]>();
  for (const {candidate} of result.judgements) grouped.set(candidate.path,[...(grouped.get(candidate.path) ?? []),candidate]);
  const plans: Array<{file:TFile;before:string;after:string;ids:Map<string,string>}> = [];
  for (const [path,blocks] of grouped) {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Source note is missing: ${path}`);
    const before = await app.vault.read(file);
    const plan = planBlockIds(before,blocks);
    plans.push({file,before,after:plan.text,ids:plan.ids});
  }
  // Vault.process rechecks the latest contents, avoiding overwriting concurrent edits.
  for (const plan of plans) if (plan.before !== plan.after) await app.vault.process(plan.file, current => {
    if (current !== plan.before) throw new Error(`Source changed: ${plan.file.path}. Refresh before saving passages. Any IDs already added are safe to keep.`);
    return plan.after;
  });
  const finish = async (): Promise<TFile> => {
    try { await waitForBlockIds(app, plans.map(plan => ({ file: plan.file, ids: [...plan.ids.values()] })), options); }
    catch (error) { if (error instanceof IndexWaitTimeout) throw new PendingSave(finish); throw error; }
  const outputPath = `${BAKED_FOLDER}/note.md`;
  const { summary, mark } = notJudged(result);
  const embeds = result.judgements.map(({candidate, unjudged, changed, kept}) => {
    const plan = plans.find(p=>p.file.path===candidate.path)!;
    return (kept ? kept.marked ? "Private:\n\n" : "Held back from Jev:\n\n" : changed ? "Changed since Jev read it:\n\n" : mark && unjudged ? "Not judged by Jev:\n\n" : "") + "!" + app.fileManager.generateMarkdownLink(plan.file,outputPath,`#^${plan.ids.get(candidate.id)}`);
  });
  const query = app.vault.getAbstractFileByPath(queryPath);
  const origin = query instanceof TFile ? `[Saved question](${query.path.split("/").map(encodeURIComponent).join("/")})` : queryPath;
  const where = spec.scope && [["folder", spec.scope.folders], ["tag", spec.scope.tags.map(line => tagsIn(line).join(", "))], ["period", spec.scope.periods]].flatMap(([name, lines]) => (lines as string[]).map(line => `${name as string}: ${line}`));
  const text = `# ${spec.question.replace(/\r?\n/g," ")}\n\nFrom ${origin} · ${new Date().toISOString()}\n\nThese passages stay in this order. Their text updates when the source notes change.\n\n${where?.length ? `The question looked only here, not in the whole vault: ${where.join("; ")}.\n\n` : ""}${summary}${embeds.join("\n\n")}\n`;
  return createUniqueNote(app,BAKED_FOLDER,spec.question,text);
  };
  return finish();
}
