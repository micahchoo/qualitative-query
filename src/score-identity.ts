import type { Block, Candidate, QuerySpec } from "./types";
import { displayText, withoutBlockIds, withoutSavedIds } from "./markdown";

/** Where every Jev request goes. Part of a score's identity: a score from one endpoint is not a score from another. */
export const ENDPOINT = "https://api.typesafe.ai/v1/systemone";

/** Bump when the questions sent to Jev change shape, so old scores are not reused for new questions. */
export const SCORING_VERSION = "jev-v1";

/**
 * What makes two scores the same score.
 *
 * Until 2026-09-21 this was spread over four files: the version in main.ts, the endpoint
 * written once in settings.ts for the cache and again in jev.ts for the request, the key in
 * engine.ts and a second key in batch.ts. Changing the endpoint where the request was made
 * left every cached score keyed by the other literal valid.
 */

/** The text Jev is shown for a passage: its heading path, then the passage. */
export function modelText(block: Block): string {
  // Saving adds an ID after any space at the end of a line, so that space is not part of the text either.
  return withHeadings(block, withoutBlockIds(displayText(block)).replace(/[ \t]+$/gm, ""));
}
/** The same text as 0.4.0 made it, block IDs included. Only for finding its scores. */
export function oldModelText(block: Block): string { return withHeadings(block, displayText(block)); }
function withHeadings(block: Block, text: string): string {
  return `${block.headingPath.length ? `[Headings: ${block.headingPath.join(" > ")}]\n` : ""}${text}`;
}

/**
 * The namespace a score lives in: scoring version, endpoint, model, and the batch size when
 * passages travel together — a passage judged beside others was asked a differently shaped
 * question, so its score is reused only for that same shape.
 */
export function scoreNamespace(model: string, batchSize = 1): string {
  return `${SCORING_VERSION}:${ENDPOINT}:${model}${batchSize > 1 ? `:batch-${batchSize}` : ""}`;
}

/**
 * The persistent key of one judgement. */
export function scoreKey(namespace: string, spec: QuerySpec, block: Block, context: string): string {
  return textKey(namespace, spec, modelText(block), context);
}
/** Where the score of the older text of an edited passage is kept, by its present text. It is never taken for a score of that text. */
export function changedKey(namespace: string, spec: QuerySpec, block: Block, context: string): string {
  return textKey(namespace, spec, modelText(block), context, { changed: true });
}
function textKey(namespace: string, spec: QuerySpec, passage: string, context: string, more = {}): string {
  return stable({ namespace, question: spec.question, criteria: spec.criteria, context, passage, keyVersion: 2, ...more });
}

/** 0.4.0 counted block IDs as text. These are ways the text may have read then: Save, or the reader, can have added IDs since. */
export function textsBefore(text: string): string[] {
  const ids = [...text.matchAll(/(?:^|[ \t])\^(qq-[A-Za-z0-9-]+)[ \t]*$/gm)].map(match => match[1]), ours = ids.filter(id => /^qq-[0-9a-f]{32}$/.test(id)), theirs = ids.filter(id => !ours.includes(id));
  const texts = [text];
  // Save put one space before its ID. Any more were in the note, and 0.4.0 counted them.
  for (const exact of [false, true]) {
    const without = (gone: string[]) => withoutSavedIds(text, id => gone.includes(id), exact);
    texts.push(without(ours), without(ids), withoutBlockIds(text, exact));
    // Which IDs 0.4.0 itself had added by then is not known, so every choice of them, while they are few.
    if (theirs.length <= MAX_UNKNOWN_IDS) for (let mask = 1; mask < 2 ** theirs.length; mask++) texts.push(without([...ours, ...theirs.filter((_, i) => mask >> i & 1)]));
  }
  return [...new Set(texts)];
}
const MAX_UNKNOWN_IDS = 8;

/** Keys 0.4.0 or older may have stored the same judgement under, for one reading of the context. The last form is keyed by location. */
export function olderScoreKeys(namespace: string, spec: QuerySpec, candidate: Candidate, context: string): string[] {
  const { id, path, lineStart, lineEnd, headingPath } = candidate;
  return textsBefore(oldModelText(candidate)).flatMap(text => [textKey(namespace, spec, text, context),
    stable({ namespace, question: spec.question, criteria: spec.criteria, context, candidate: { id, path, lineStart, lineEnd, headingPath, text } })]);
}

/** JSON with keys in a fixed order, so equal objects make equal keys. */
function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
}
