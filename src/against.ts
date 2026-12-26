import { withoutComments } from "./comments";
import { displayText } from "./markdown";
import { sharedWords } from "./search";
import type { ShownPassage } from "./selection";
import type { Block, Judgement, QueryCriteria, QueryResult } from "./types";
import { AGAINST, PRESETS } from "./wording";

/**
 * Passages that argue against a sentence of the person.
 *
 * The search on this device finds what is near the sentence, and what agrees with it is as near as what does not. On
 * 105 passages with a known side, words such as “but” and “not” named an objection rightly in 43 of 100. So nothing
 * here is called an objection until the person or Jev says so.
 */
export const isAgainst = ({ mode, instructions }: QueryCriteria): boolean => mode === "generic" && instructions === PRESETS[AGAINST].instructions;

/** From here on Jev is read as sure, and from the second one as leaning that way. */
const SURE = 0.8, LEANS = 0.5;
type Selection = QueryResult["selection"];
const judged = ({ kept, unjudged }: Judgement, selection: Selection): boolean => selection === "jev" && !kept && !unjudged;

/** Whether somebody said that this passage argues against the sentence: the person, or Jev. */
export const saidAgainst = (judgement: Judgement, selection: Selection): boolean => judgement.manuallyIncluded === true || (judged(judgement, selection) && judgement.score >= LEANS);
/** What a save writes. A near passage of which nobody said anything is no finding. */
export const findings = (shown: readonly ShownPassage[], selection: Selection): ShownPassage[] => shown.filter(({ judgement }) => saidAgainst(judgement, selection));

/** Who said what about a passage. */
export function verdict(judgement: Judgement, selection: Selection): string {
  const score = judgement.score.toFixed(2), jev = judged(judgement, selection) ? `Jev: ${judgement.score >= SURE ? "argues against it" : judgement.score >= LEANS ? "perhaps argues against it" : "does not argue against it"} · ${score}${judgement.changed ? " · changed since Jev read it" : ""}` : undefined;
  return [judgement.manuallyIncluded && "You: argues against it", jev].filter(Boolean).join(" · ") || "Nobody judged this";
}

const NAMED = 5;
/** Why the search found a passage. That says nothing about its side. */
export function whyFound(sentence: string, block: Block): string {
  const words = sharedWords(sentence, block.searchText || displayText(block)), more = words.length - NAMED;
  return words.length ? `Found because it shares ${words.slice(0, NAMED).map(word => `“${word}”`).join(", ")}${more > 0 ? ` and ${more} more` : ""}.` : "Found by its meaning. It shares no word with your sentence.";
}

const number = (count: number): string => count.toLocaleString();
/** What was looked at and by whom. It never says that nothing argues against the sentence, because nobody can know that. */
export function overview({ stats, selection }: Pick<QueryResult, "stats" | "selection">, shown: readonly ShownPassage[]): string {
  if (!stats) return "";
  const near = stats.shortlisted - stats.overlapRemoved, rest = Math.max(0, stats.searchable - near), yours = shown.filter(({ judgement }) => judgement.manuallyIncluded).length;
  const open = rest ? `Nobody looked at the other ${number(rest)} of ${number(stats.searchable)} passages, so this does not show that nothing argues against your sentence.` : "Every passage that this question can search is near your sentence. That does not show that nothing argues against it.";
  if (!near && !yours) return `No passage is near your sentence. That does not show that nothing argues against it: only words and meanings near yours were looked for, in ${number(stats.searchable)} passages. Write the sentence in other words, or only its main point.`;
  const { checked, passed, threshold } = stats, byJev = selection === "jev" || checked > 0;
  return [byJev ? `Jev judged ${number(checked)} of the ${number(near)} passages near your sentence, and gave ${passed ? number(passed) : "none"} of them ${threshold} or more.` : `These passages are near your sentence. ${yours ? "Some" : "Nobody judged them, and some"} can agree with it. Read them, and say which argue against it.`,
    yours && `You said it of ${number(yours)}.`, open].filter(Boolean).join(" ");
}

/** A question claims nothing. */
export const claimsNothing = (sentence: string): boolean => /[?？؟]["”’»)\]]*\s*$/.test(sentence);

/** The most letters of a selection that count as a sentence or two. */
export const LONGEST = 600;
/**
 * The words of a selected text in one line, without the signs that begin a line and without block IDs. Links stay as they
 * are written: by them the plugin knows that the words name a private note.
 */
export const sentenceFrom = (selected: string): string => withoutComments(selected).split(/\r?\n/)
  .map(line => line.replace(/^(?:\s*(?:>|#{1,6}(?=\s)|[-*+](?=\s)|\d+[.)](?=\s)|\[[^\]]\](?=\s)))+/, "").replace(/\s\^[A-Za-z0-9-]+\s*$/, "").trim()).filter(Boolean).join(" ");
/** A passage that says the sentence and nothing more, such as the one that it was taken from. Nobody has to judge that. */
export function repeats(sentence: string, block: Block): boolean {
  const letters = (text: string) => sentenceFrom(text).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), said = letters(sentence);
  return said !== "" && letters(displayText(block)) === said;
}
