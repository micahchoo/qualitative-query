import { asScalar, parseQuery } from "./query";
import type { QuerySpec } from "./types";

export const PRESETS: Record<string, { name: string; instructions: string; yes: string; no: string }> = {
  relevant: { name: "Relevant passages", instructions: "Select passages that directly answer the question with substantive content.", yes: "The passage contributes an answer, explanation, or specific example.", no: "It only mentions the topic or is unrelated." },
  definitions: { name: "Definitions", instructions: "Select passages that define the subject or explain its boundaries.", yes: "It states what the subject means or a condition that distinguishes it.", no: "It merely mentions the subject or gives an example without explaining its meaning." },
  distinctions: { name: "Distinctions", instructions: "Select passages that explain the distinction asked about.", yes: "It directly contrasts the concepts or gives an example demonstrating the difference.", no: "It discusses only one concept without explaining the distinction." },
  practices: { name: "Concrete practices", instructions: "Select passages describing an actionable practice relevant to the question.", yes: "It describes what someone does and why or what changes as a result.", no: "It only praises an ideal or names a practice without describing it." },
  evidence: { name: "Evidence", instructions: "Select passages providing specific evidence relevant to the question.", yes: "It describes an observation, study, event, or concrete example supporting a claim.", no: "It only asserts a claim, uses a metaphor, or mentions evidence without describing it." },
  // Jev gets these words, and a note is known by them. A change would make other questions of those that are saved.
  against: { name: "What argues against my sentence", instructions: "The question is a claim that the reader holds. Select passages that argue against this claim.", yes: "It gives a reason, a finding, an experience, or an exception that, if true, makes the claim less likely or true in fewer cases.", no: "It supports the claim, only shares its subject or its words, or names an objection in order to reject it." },
};
/** The words are a sentence that the person holds for true. */
export const AGAINST = "against";
/** The rules are those of the saved question that this one began with. */
export const OWN = "own";

/** How many passages a new question shows. Without a judge, 12 instead of 6 held twice as many of the objections in a test. */
export const usualLimit = (lookFor: string): number => lookFor === AGAINST ? 12 : 6;

/** One way to ask: all that a question note says, in the form in which a person types it. */
export interface Wording {
  question: string;
  /** A preset, or `OWN`. */
  lookFor: string;
  /** Empty: as the preset says. */
  include: string;
  exclude: string;
  /** Where to look. Each line of the text is one line of the block. */
  folder: string;
  tag: string;
  period: string;
  /** From a saved question. The rest of this has no field: it is shown, and it goes with the question. */
  mode: "generic" | "default";
  instructions: string;
  limit?: number;
  threshold?: number;
  adjacent?: number;
  /** Notes, sections or blocks, by their full path. */
  context: string[];
}

export const newWording = (words: Partial<Wording> = {}): Wording =>
  ({ question: "", lookFor: "relevant", include: "", exclude: "", folder: "", tag: "", period: "", mode: "generic", instructions: "", limit: usualLimit(words.lookFor ?? "relevant"), threshold: 0.5, adjacent: 0, context: [], ...words });
/** The same words, for other passages. A limit that the person set stays. */
export const lookingFor = (lookFor: string, { lookFor: before, limit }: Wording): Partial<Wording> => ({ lookFor, ...(limit === usualLimit(before) ? { limit: usualLimit(lookFor) } : {}) });

/** All that some program takes for the end of a line, or that no note can hold: the control signs without the tab, U+2028 and U+2029. */
const BREAKS = /(?:[^\P{Cc}\t]|[\u2028\u2029])+/u, BREAKS_AND_SPACE = new RegExp(`\\s*${BREAKS.source}\\s*`, "gu");
/** Half of a sign comes back from the disk as U+FFFD, and a row of backticks could end the block. */
const plainSigns = (text: string): string => text.replace(/[\uD800-\uDFFF]/gu, "\uFFFD").replace(/`{3,}/g, run => "'".repeat(run.length));
/** A block has one line for each value. */
const oneLine = (text: string): string => plainSigns(text.replace(BREAKS_AND_SPACE, " ")).trim();
/** Words that the reader of the block would take for a number, a list or quotes stand in quotes. */
const value = (text: string): string => { const line = oneLine(text); return asScalar(line) === line ? line : `"${line}"`; };

export const isBlank = ({ question }: Wording): boolean => !oneLine(question);
export const titleOf = ({ question }: Wording): string => oneLine(question);

/** For the name of a note. A sentence ends with a full stop, and a name such as “It is so..md” looks like a mistake. */
export const nameOf = ({ question, lookFor }: Pick<Wording, "question" | "lookFor">): string => lookFor === AGAINST ? question.replace(/[.\s]+$/, "") : question;

/** What stands between the fences. */
export function blockOf(wording: Wording): string {
  const { lookFor, include, exclude, mode, instructions, limit, threshold, adjacent, context } = wording, preset = PRESETS[lookFor] as typeof PRESETS[string] | undefined;
  const lines = (name: "folder" | "tag" | "period") => wording[name].split(BREAKS).map(line => plainSigns(line).trim()).filter(Boolean).map(line => `${name}: ${line}`);
  const rules = [["instructions", preset?.instructions ?? instructions], ["true", oneLine(include) || preset?.yes], ["false", oneLine(exclude) || preset?.no]].flatMap(([name, text]) => text ? [`${name}: ${value(text)}`] : []);
  const numbers = Object.entries({ limit, threshold, adjacent }).flatMap(([name, number]) => number === undefined ? [] : [`${name}: ${number}`]);
  return [`question: ${value(wording.question)}`, `mode: ${preset ? "generic" : mode}`, ...rules, ...numbers,
    ...(context.length ? [`context: ${context.map(path => `[[${path}]]`).join(" ")}`] : []), ...lines("folder"), ...lines("tag"), ...lines("period")].join("\n");
}

/** The note that a save makes. Nothing in it is written by a model. */
export function noteOf(wording: Wording): string {
  if (isBlank(wording)) throw new Error("Enter a question and choose what to look for.");
  return `# ${titleOf(wording)}\n\n\`\`\`qualitative-query\n${blockOf(wording)}\n\`\`\`\n`;
}

/** The reader of the block takes one pair of quotes off. A name that has its own gets a pair, or each way through the fields would take one more. So does a line without a name, or it would be gone and the tab would look everywhere. */
const places = (lines: readonly string[] = []): string => lines.map(line => /^(?:(["']).*\1)?$/s.test(line) ? `"${line}"` : line).join("\n");

/** The wording of a question that is on the screen, with its rules, limits, context and place. */
export function wordingOf({ question, criteria, limit, threshold, adjacent, contextPaths, scope }: QuerySpec): Wording {
  const known = Object.entries(PRESETS).find(([, preset]) => criteria.mode === "generic" && preset.instructions === criteria.instructions && criteria.true && criteria.false), preset = known?.[1];
  return { question, lookFor: known?.[0] ?? OWN, include: criteria.true === preset?.yes ? "" : criteria.true ?? "", exclude: criteria.false === preset?.no ? "" : criteria.false ?? "",
    folder: places(scope?.folders), tag: places(scope?.tags), period: places(scope?.periods), mode: criteria.mode, instructions: preset ? "" : criteria.instructions ?? "", limit, threshold, adjacent, context: contextPaths };
}

export const sameWording = (a: Wording, b: Wording): boolean => isBlank(a) ? isBlank(b) : !isBlank(b) && blockOf(a) === blockOf(b);
/** How the plugin reads the note of this wording. */
export const specOf = (wording: Wording): QuerySpec => parseQuery("", "", "", blockOf(wording));
/** The same for all that looks at many wordings: one that cannot be read must not take the others with it. */
export function readable(wording: Wording): QuerySpec | undefined { try { return specOf(wording); } catch { return undefined; } }

/**
 * What a tab keeps of a wording. Version 0.11.0 and older do not know the rules of `AGAINST` by name, and would ask Jev
 * without any. As the own rules of a question they know them.
 */
export function kept(wording: Wording): Wording {
  if (wording.lookFor !== AGAINST) return wording;
  const { instructions, yes, no } = PRESETS[AGAINST];
  return { ...wording, lookFor: OWN, mode: "generic", instructions, include: wording.include || yes, exclude: wording.exclude || no };
}
export function unkept(wording: Wording): Wording {
  const { instructions, yes, no } = PRESETS[AGAINST];
  if (wording.lookFor !== OWN || wording.mode !== "generic" || wording.instructions !== instructions) return wording;
  return { ...wording, lookFor: AGAINST, instructions: "", include: wording.include === yes ? "" : wording.include, exclude: wording.exclude === no ? "" : wording.exclude };
}
