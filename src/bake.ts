import { idPlace } from "./id-place";
import { tagsIn } from "./scope";
import { IndexWaitTimeout, waitForBlockIds, type IndexWaitOptions } from "./index-wait";
import { createUniqueNote } from "./notes";
import { textName, wordsName } from "./manual-selection";
import { markOf, withMark } from "./private-notes";
import { recordLine, type Mark, type SavedRecord } from "./saved-note";
import { TFile, type App } from "obsidian";
import type { Block, Judgement, QueryResult, QuerySpec } from "./types";

export const BAKED_FOLDER = "Baked queries";
/** 0.4.0 wrote its IDs with dashes. Without them, `textsBefore` can tell which IDs its scores never saw. */
const newId = (): string => `qq-${crypto.randomUUID().replaceAll("-", "")}`;
/** The block ID that a passage has in its note. */
export function idOf(lines: readonly string[], block: Block): string | undefined {
  const { line, own, behind } = idPlace(lines, block), inline = own && !behind ? undefined : /\s\^([A-Za-z0-9-]+)\s*$/.exec(lines[line] ?? "")?.[1];
  if (inline || block.kind === "list") return inline;
  let after = line + 1;
  while (after < lines.length && !lines[after].trim()) after++;
  return lines[after]?.match(/^\^([A-Za-z0-9-]+)\s*$/)?.[1];
}
/** Validate every range before editing. Edits are applied bottom-up to preserve offsets. */
export function planBlockIds(source: string, blocks: Block[], makeId = newId): { text: string; ids: Map<string, string> } {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const ids = new Map<string, string>();
  const edits: Array<{line: number; insert?: string[]; append?: string}> = [];
  const used = new Set([...source.matchAll(/\^([A-Za-z0-9-]+)\b/g)].map(m=>m[1]));
  const ranges: Block[] = [], placed = new Map<number, string>();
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
    const { line, own } = idPlace(lines, block);
    // An item and the line in which its sentence goes on have one ID in Obsidian.
    let id = idOf(lines, block) ?? placed.get(line);
    if (!id) {
      id = makeId();
      if (!/^[A-Za-z0-9-]+$/.test(id) || used.has(id)) throw new Error("Could not allocate a unique block ID. Try baking again.");
      used.add(id);
      placed.set(line, id);
      edits.push(own ? {line,insert:["",`^${id}`,""]} : {line,append:` ^${id}`});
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

/** A note whose passages have a block ID, by the name of each passage. */
interface Anchored { file: TFile; before: string; after: string; ids: Map<string, string> }
/** Give each of these passages a block ID in its own note. Throws when a note says something else by now. */
async function anchor(app: App, blocks: readonly Block[]): Promise<Anchored[]> {
  const grouped = new Map<string, Block[]>();
  for (const block of blocks) grouped.set(block.path, [...(grouped.get(block.path) ?? []), block]);
  const plans: Anchored[] = [];
  for (const [path, passages] of grouped) {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Source note is missing: ${path}`);
    const before = await app.vault.read(file), plan = planBlockIds(before, passages);
    plans.push({ file, before, after: plan.text, ids: plan.ids });
  }
  // Vault.process rechecks the latest contents, avoiding overwriting concurrent edits.
  for (const plan of plans) if (plan.before !== plan.after) await app.vault.process(plan.file, current => {
    // Obsidian leaves out the byte order mark when it reads, and hands it over here.
    const mark = current.startsWith("\uFEFF") && !plan.before.startsWith("\uFEFF") ? "\uFEFF" : "";
    if (current.slice(mark.length) !== plan.before) throw new Error(`Source changed: ${plan.file.path}. Refresh before saving passages. Any IDs already added are safe to keep.`);
    return mark + plan.after;
  });
  return plans;
}
const indexed = (app: App, plans: readonly Anchored[], options: IndexWaitOptions): Promise<void> => waitForBlockIds(app, plans.map(({ file, ids }) => ({ file, ids: [...ids.values()] })), options);

/** Block IDs for these passages, once Obsidian knows them. */
export async function anchored(app: App, blocks: readonly Block[], options: IndexWaitOptions = {}): Promise<Map<string, string>> {
  const plans = await anchor(app, blocks);
  if (plans.length) await indexed(app, plans, options);
  return new Map(plans.flatMap(({ ids }) => [...ids]));
}

export const embedOf = (app: App, file: TFile, id: string, from = `${BAKED_FOLDER}/note.md`): string => `!${app.fileManager.generateMarkdownLink(file, from, `#^${id}`)}`;
/** What stands above a passage in the note. `mixed`: some of its passages were judged and others were not. */
export const markFor = ({ kept, changed, unjudged }: Judgement, mixed: boolean): Mark | undefined =>
  kept ? kept.marked ? "Private:" : "Held back from Jev:" : changed ? "Changed since Jev read it:" : mixed && unjudged ? "Not judged by Jev:" : undefined;

/** `wide`: the reader looked in the whole vault, although the note of the question names a place. */
export async function bakeNote(app: App, result: QueryResult, spec: QuerySpec, queryPath: string, options: IndexWaitOptions & { wide?: boolean; /** What the passages are to the words of the question, when they do not answer it. */ about?: string } = {}): Promise<TFile> {
  if (!result.judgements.length) throw new Error("No passages to save. Open a question and wait for results.");
  const { judgements } = result;
  return save(app, judgements.map(({ candidate, kept }) => ({ block: candidate, marked: kept?.marked === true })), { ...options, question: await textName(spec.question) }, embeds => {
    const { summary, mark } = notJudged(result);
    const where = spec.scope && [["folder", spec.scope.folders], ["tag", spec.scope.tags.map(line => tagsIn(line).join(", "))], ["period", spec.scope.periods]].flatMap(([name, lines]) => (lines as string[]).map(line => `${name as string}: ${line}`));
    const passages = embeds.map((embed, i) => { const above = markFor(judgements[i], mark); return `${above ? `${above}\n\n` : ""}${embed}`; });
    return { title: options.about ? spec.question.replace(/[.\s]+$/, "") : spec.question, text: `# ${spec.question.replace(/\r?\n/g," ")}\n\nFrom ${linkTo(app, "Saved question", queryPath) ?? queryPath} · ${new Date().toISOString()}\n\n${options.about ? `${options.about}\n\n` : ""}These passages stay in this order. Their text updates when the source notes change.\n\n${where?.length ? `The question looked only here, not in the whole vault: ${where.join("; ")}.\n\n` : ""}${summary}${passages.join("\n\n")}` };
  });
}

const linkTo = (app: App, name: string, path: string | undefined): string | undefined =>
  path !== undefined && app.vault.getAbstractFileByPath(path) instanceof TFile ? `[${name}](${path.split("/").map(encodeURIComponent).join("/")})` : undefined;

/** A question of two, for the note of what they share. `path`: undefined when it stands in no note. */
export interface SharedBy { words: string; path?: string }
/**
 * A note with what two questions share. It has no score and no count of either question, because those are measures of
 * one question each. `secret`: one of the questions is private, so the note that repeats its words is private too.
 */
export async function bakeShared(app: App, passages: ReadonlyArray<{ block: Block; mark?: Mark }>, [first, second]: readonly [SharedBy, SharedBy], secret: boolean, options: IndexWaitOptions = {}): Promise<TFile> {
  if (!passages.length) throw new Error("The two questions share no passage, so there is nothing to save.");
  return save(app, passages.map(({ block, mark }) => ({ block, marked: mark === "Private:" })), options, embeds => {
    const name = (of: (words: string) => string) => `Shared by “${of(first.words)}” and “${of(second.words)}”`, tried = "a question that you tried";
    const text = `# ${name(cut)}\n\nFrom ${linkTo(app, "First question", first.path) ?? tried} and ${linkTo(app, "Second question", second.path) ?? tried} · ${new Date().toISOString()}\n\nBoth questions showed these passages when this was saved. They stand in the order of the first one. Their text updates when the source notes change.\n\n${embeds.map((embed, i) => `${passages[i].mark ? `${passages[i].mark}\n\n` : ""}${embed}`).join("\n\n")}`;
    // No name of a file takes a question mark.
    return { title: name(words => cut(words).replace(/[\s?.!:]+$/, "")), text: secret ? withMark(`${BAKED_FOLDER}/note.md`, text) : text };
  });
}
/** Both questions must have a place in the name of the note. */
const cut = (words: string): string => { const line = words.replace(/\s+/g, " ").trim(); return line.length > 38 ? `${line.slice(0, 37).replace(/[\ud800-\udbff]$/, "").trimEnd()}…` : line; };

/** Give each passage a block ID in its own note, wait until Obsidian knows them, and make one new note that shows them. `question`: its fingerprint, for the record. */
async function save(app: App, blocks: ReadonlyArray<{ block: Block; marked: boolean }>, { question, wide, ...options }: IndexWaitOptions & { question?: string; wide?: boolean }, note: (embeds: string[]) => { title: string; text: string }): Promise<TFile> {
  const plans = await anchor(app, blocks.map(({ block }) => block));
  const planOf = (block: Block) => plans.find(({ file }) => file.path === block.path)!, idFor = (block: Block) => planOf(block).ids.get(block.id)!;
  // Of a private passage not even a fingerprint: this note can go to other people, and a short text can be guessed from one.
  const passages = await Promise.all(blocks.map(async ({ block, marked }): Promise<[string, string]> => [idFor(block), marked || markOf(block.path, planOf(block).before) ? "" : await wordsName(block)]));
  const record: SavedRecord = { ...(question ? { question } : {}), ...(wide ? { wide: true } : {}), passages };
  const finish = async (): Promise<TFile> => {
    try { await indexed(app, plans, options); }
    catch (error) { if (error instanceof IndexWaitTimeout) throw new PendingSave(finish); throw error; }
    const { title, text } = note(blocks.map(({ block }) => embedOf(app, planOf(block).file, idFor(block))));
    return createUniqueNote(app, BAKED_FOLDER, title, `${text}\n\n${recordLine(record)}\n`);
  };
  return finish();
}
