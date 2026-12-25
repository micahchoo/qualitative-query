import { TFile } from "obsidian";
import { extentOf, unreadNote, whyAbsent, type Absence, type Missing } from "./absence";
import { Answers, type Answer, type AnswerHost } from "./answers";
import { questionKey, updateChoices, words, type PassageRef } from "./manual-selection";
import { displayText, withoutBlockIds } from "./markdown";
import { MARKS, type Mark } from "./saved-note";
import type { PrivateNotes } from "./private-notes";
import { GONE, type Listed } from "./went-private";
import type { Question } from "./questions";
import type { Block, QuerySpec } from "./types";

/**
 * Two questions beside each other: which passages both show, and which only one shows, with the reason.
 *
 * It asks both as they stand, with their choices, limits and places, over the same passages of the vault. It sends
 * nothing and writes nothing.
 *
 * A passage is the lines that a question found. Text that a question draws near it does not count as found, and a row
 * says so. Two questions can find a list item and one line inside it. Then they share the line, because both show it.
 */
export interface PairHost extends AnswerHost { privacy: Pick<PrivateNotes, "now" | "origin"> }
export type Which = 0 | 1;
export const NAMES = ["first", "second"] as const;

/** One question of the pair, as it was answered. */
export interface Side { question: Question; spec: QuerySpec; answer: Answer; /** Why Jev gets nothing of it. */ secret?: string }
export interface PairRow extends Listed {
  key: string;
  /** The question that shows it alone. Undefined: both show it. */
  only?: Which;
  block: Block;
  mark?: Mark;
  /** Its place in each answer, from 1. */
  places: [number | undefined, number | undefined];
  /** Its name in each question, for a choice there. */
  refs: [PassageRef | undefined, PassageRef | undefined];
  about: string[];
  /** The other question came close to it. */
  near: boolean;
  words: () => string;
}
export interface Pair { sides: [Side, Side]; rows: PairRow[]; /** What the reader must know about the whole. */ notes: string[]; /** Two pairs with the same sign say the same. */ sign: string }

const MOMENTS = 5;
const NEAR: ReadonlySet<Absence> = new Set<Absence>(["removed", "shown", "nearby", "below", "limit"]);
const holds = (wide: Block, narrow: Block): boolean => wide.path === narrow.path && wide.lineStart <= narrow.lineStart && wide.lineEnd >= narrow.lineEnd;
const count = (of: number): string => `${of} passage${of === 1 ? "" : "s"}`;

export async function putBeside(host: PairHost, questions: readonly [Question, Question], signal: AbortSignal): Promise<Pair> {
  const answers = new Answers(host);
  let both: [Answer, Answer];
  // Both must speak of the same notes. A note that changes between the two would be a difference that no question makes.
  for (let i = 1; ; i++) {
    both = [await answersOf(answers, questions, 0, signal), await answersOf(answers, questions, 1, signal)];
    signal.throwIfAborted();
    if (both[0].base.corpus === both[1].base.corpus) break;
    if (i >= MOMENTS) throw new Error("Your notes go on changing, so the two answers would not be about the same notes. Try again in a moment.");
  }
  const secrets = await Promise.all(questions.map(async ({ file, tried }) => file ? host.privacy.now(file) : tried?.asked.from && host.privacy.origin(tried.asked.from)));
  const sides = ([0, 1] as const).map(which => ({ question: questions[which], spec: both[which].spec, answer: both[which], secret: secrets[which] })) as [Side, Side];
  const rows = await rowsOf(host, both), notes = [...notesOf(host, sides), ...hiddenByBoth(host, both)];
  signal.throwIfAborted();
  const sign = JSON.stringify([rows.map(({ key, only, block, secret, places, about }) => [key, only, words(block), secret, places, about]), notes, sides.map(({ question, spec, secret }) => [question.words, questionKey(spec), secret])]);
  return { sides, rows, notes, sign };
}

async function answersOf(answers: Answers, questions: readonly [Question, Question], which: Which, signal: AbortSignal): Promise<Answer> {
  try { return await answers.to(questions[which].asked, signal); }
  catch (error) { signal.throwIfAborted(); throw new Error(`The ${NAMES[which]} question cannot be answered now. ${error instanceof Error ? error.message : String(error)}`); }
}

async function rowsOf({ app, privacy, index }: PairHost, both: [Answer, Answer]): Promise<PairRow[]> {
  interface Found { block: Block; place: number; ref?: PassageRef }
  const found = both.map(({ shown, review }) => shown.map(({ judgement: { candidate } }, i): Found => ({ block: candidate, place: i + 1, ref: review.refs.get(candidate.id) }))) as [Found[], Found[]];
  const shared = new Map<string, { block: Block; pair: [Found, Found]; about: string[]; exact: boolean }>(), met: [Set<Found>, Set<Found>] = [new Set(), new Set()];
  for (const one of found[0]) for (const other of found[1]) {
    if (!holds(one.block, other.block) && !holds(other.block, one.block)) continue;
    met[0].add(one); met[1].add(other);
    const exact = one.block.id === other.block.id, wide = holds(one.block, other.block) ? 0 : 1, { block } = wide ? one : other;
    if (shared.get(block.id)?.exact || (shared.has(block.id) && !exact)) continue;
    shared.set(block.id, { block, pair: [one, other], exact, about: exact ? [] : [`The ${NAMES[wide]} question shows it as a part of a longer passage.`] });
  }
  const secrets = new Map<string, string | undefined>(), rows: PairRow[] = [];
  const add = async (row: Omit<PairRow, "file" | "secret" | "words" | "mark">): Promise<void> => {
    const { path } = row.block, there = app.vault.getAbstractFileByPath(path), file = there instanceof TFile ? there : undefined;
    if (!secrets.has(path)) secrets.set(path, file ? await privacy.now(file) : GONE);
    const secret = secrets.get(path), kept = both.map(({ base }) => base.keeps?.(row.block)).find(Boolean);
    rows.push({ ...row, file, secret, mark: secret !== undefined ? MARKS[0] : kept && MARKS[kept.marked ? 0 : 1], words: () => withoutBlockIds(displayText(row.block)).trim() });
  };
  for (const { block, pair: [one, other], about } of [...shared.values()].sort((a, b) => a.pair[0].place - b.pair[0].place || a.block.lineStart - b.block.lineStart))
    await add({ key: `= ${block.id}`, block, places: [one.place, other.place], refs: [one.ref, other.ref], about, near: false });
  for (const which of [0, 1] as const) {
    const other = (1 - which) as Which, alone: Array<Omit<PairRow, "file" | "secret" | "words" | "mark">> = [];
    for (const one of found[which]) {
      if (met[which].has(one)) continue;
      const answer = both[other], missing = whyAbsent(one.block, answer, index);
      alone.push({ key: `${which} ${one.block.id}`, only: which, block: one.block, places: which ? [undefined, one.place] : [one.place, undefined], refs: which ? [undefined, one.ref] : [one.ref, undefined], about: [reason(missing, other, answer)], near: NEAR.has(missing.why) });
    }
    // What the other question almost shows comes first: there the two are closest to each other.
    for (const row of [...alone.filter(({ near }) => near), ...alone.filter(({ near }) => !near)]) await add(row);
  }
  return rows;
}

function reason({ why, extent }: Missing, other: Which, { shown, base }: Answer): string {
  const name = NAMES[other], unknown = `so nothing is known about the ${name} question.`;
  const found = `Close: the ${name} question finds ${{ same: "it too", wider: "it too, as a part of a longer passage", part: "a part of it" }[extent]}`;
  switch (why) {
    case "removed": return extent === "part" ? `You took a part of it out of the ${name} question.` : `You took it out of the ${name} question${extent === "wider" ? ", as a part of a longer passage" : ""}.`;
    case "shown": return extent === "part" ? `The ${name} question shows a part of it.` : `The ${name} question shows it as a part of a longer passage.`;
    case "nearby": return `The ${name} question shows ${extent === "part" ? "a part of these words" : "these words too"}, but only as text near another passage.`;
    case "below": return `${found}, but the score there is below the minimum score of that question.`;
    case "limit": return `${found}, but shows ${count(shown.length)}, and others come first.`;
    case "place": return `The ${name} question does not look in this note.`;
    case "window": return `The ${name} question did not look so far: it takes the best ${base.stats!.windowLimit.toLocaleString()} matches in your notes, and more were there. So this can be a match too.`;
    case "skipped": return `Questions skip the folder of this note now, ${unknown}`;
    case "unread": return `This note cannot be read now, ${unknown}`;
    case "unknown": return `This note changed a moment ago, ${unknown} Select Look again.`;
    case "none": return `It is not among the matches of the ${name} question.`;
  }
}

function notesOf({ index }: PairHost, sides: [Side, Side]): string[] {
  const notes: string[] = [], [one, other] = sides, judged = sides.map(({ answer: { base } }) => base.selection === "jev" && (base.stats?.checked ?? 0) + (base.stats?.changed ?? 0) > 0), key = sides.some(({ answer: { base } }) => base.keeps);
  if (questionKey(one.spec) === questionKey(other.spec)) notes.push("Both ask the same. So a difference comes only from your choices, or from the limit, the minimum score or the place of a question.");
  if (key && judged[0] !== judged[1]) notes.push(`Jev has judged passages of the ${NAMES[judged[0] ? 0 : 1]} question, and none of the ${NAMES[judged[0] ? 1 : 0]}. That one shows local matches, and a local match can be no answer.`);
  else if (key && !judged[0]) notes.push("Jev has judged no passage of either question. Both show local matches, and a local match can be no answer.");
  else if (key) for (const [i, { answer: { base: { stats } } }] of sides.entries()) if (stats?.unjudged) notes.push(`Jev has not judged ${stats.unjudged} of the matches of the ${NAMES[i]} question as they are now. A check there can change this list.`);
  return [...notes, ...unreadNote(index), ...new Set(sides.flatMap(({ answer: { base } }) => base.warning ? [base.warning] : []))];
}

/** What both find and neither shows, in the notes of no list. The person can want exactly that passage. */
function hiddenByBoth({ index }: PairHost, both: [Answer, Answer]): string[] {
  const [first, second] = both.map(({ base }) => [...base.belowThreshold ?? [], ...base.beyondLimit ?? []].map(({ candidate }) => candidate)), inNote = new Map<string, Block[]>(), found = new Map<string, Block>();
  for (const block of second) { const note = inNote.get(block.path); if (note) note.push(block); else inNote.set(block.path, [block]); }
  // One can find a list, and the other an item in it. The item is what both find.
  for (const one of first) for (const other of inNote.get(one.path) ?? []) { const extent = extentOf(one, other); if (extent) { const narrow = extent === "part" ? one : other; found.set(narrow.id, narrow); } }
  const many = [...found.values()].filter(block => both.every(answer => { const { why } = whyAbsent(block, answer, index); return why === "below" || why === "limit"; })).length;
  return many ? [`Both questions also find ${count(many)} that neither shows, because of a limit or a minimum score. To see ${many === 1 ? "it" : "them"}, change that number in one of the questions.`] : [];
}

/** The note of a question with one passage taken out of it, or put back. `of`: the question for which the person decided. Throws when it asks something else by now. */
export function choose(host: PairHost, now: Question, of: QuerySpec, passage: PassageRef, back: boolean): (text: string) => string {
  const { spec } = new Answers(host).read(now.asked);
  if (questionKey(spec) !== questionKey(of)) throw new Error("This question has other words or rules now, so nothing was changed. Look again first.");
  return text => updateChoices(text, spec, [back ? { kind: "put-back", passages: [passage] } : { kind: "remove", passage }]);
}
