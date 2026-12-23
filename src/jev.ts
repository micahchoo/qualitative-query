import { requestUrl } from "obsidian";
import { ENDPOINT } from "./score-identity";
import type { Contribution, JevResponse, OfferedPassage, Offer, QueryCriteria, Score } from "./types";

/** How long a request to Jev may take, its repeats included. */
export const ANSWER_SECONDS = 60;

export interface JevTransport { post(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: unknown }> }
const defaultTransport: JevTransport = { post: async (url, headers, body) => {
  const response = await requestUrl({ url, method: "POST", headers, body: JSON.stringify(body), throw: false });
  // Reading `json` throws when the body is something else, and would hide the status.
  let json: unknown;
  try { json = response.json; } catch { json = undefined; }
  return { status: response.status, json };
} };

/** Jev refused a request because it is busy. The same request can be made again. */
export class JevBusy extends Error {}
/** Jev answered this request with an error, or with something that is no answer. Another request can still go well. */
export class JevRefused extends Error {}

/**
 * Named questions for one passage. Ids are local; TypeSafe does not send them to the model.
 * `field` points the question at one passage inside a batched state, the way the API reference
 * and jev.directory's Jev Review point a question at one field. Undefined for a lone passage,
 * whose state carries nothing else to confuse it with.
 */
function questionsFor(question: string, criteria: QueryCriteria, field?: string): Record<string, unknown> {
  const questions: Record<string, unknown> = {};
  const ask = (text: string): string | Record<string, string> => field ? { question: text, inspect: field } : text;
  if (criteria.mode === "generic") {
    questions.relevant = { type: "noul", instructions: ask(criteria.instructions ?? `Does this passage answer the question: “${question}”?`), criteria: { true: criteria.true ?? "The passage directly addresses the question with substantive content.", false: criteria.false ?? "The passage only mentions the topic or is unrelated." } };
  } else {
    questions.definition = { type: "noul", instructions: ask(`For the question “${question}”, does this passage directly define the subject?`), criteria: { true: "It states what the subject is or means, rather than merely mentioning it.", false: "It mentions, illustrates, or uses the subject without defining it." } };
    questions.condition = { type: "noul", instructions: ask(`For the question “${question}”, does this passage state a condition that makes the subject apply?`), criteria: { true: "It states a qualifying condition, test, boundary, or necessary feature.", false: "It does not give a condition or boundary for the subject." } };
    questions.distinction = { type: "noul", instructions: ask(`For the question “${question}”, does this passage distinguish the subject from a related concept?`), criteria: { true: "It contrasts, separates, or clarifies the subject against another concept.", false: "It does not distinguish the subject from a related concept." } };
    questions.contribution = { type: "choice", instructions: ask(`Which contribution does this passage make toward answering “${question}”?`), criteria: { definition: "Directly defines the subject.", condition: "States qualifying conditions, tests, or boundaries.", distinction: "Distinguishes the subject from related concepts.", other: "None of those; it is another kind of relevant contribution." } };
  }
  return questions;
}

function requestBody(model: string, question: string, passages: Array<{ id: string; text: string }>, criteria: QueryCriteria, context: string): object {
  if (passages.length === 1) return { model, state: { question, candidate_passage: passages[0].text, context_notes: context }, questions: questionsFor(question, criteria) };
  return {
    model,
    state: { question, context_notes: context, passages: Object.fromEntries(passages.map(passage => [passage.id, passage.text])) },
    questions: Object.fromEntries(passages.flatMap(passage => Object.entries(questionsFor(question, criteria, `passages.${passage.id}`)).map(([id, value]) => [`${passage.id}.${id}`, value]))),
  };
}

/** The body of one request: these passages, beside exactly what the offer showed. */
function bodyFor(offer: Offer, passages: Array<Pick<OfferedPassage, "text">>): object {
  // Every id has the same length, so a request has the same size wherever its passages stand.
  return requestBody(offer.model, offer.asked.question, passages.map(({ text }, index) => ({ id: `p${100 + index}`, text })), offer.asked.criteria, offer.context);
}

/** Characters that checking the first `count` passages sends, measured on the real requests. */
export function requestSizes(offer: Offer, count: number): { requests: number; total: number } {
  const passages = offer.passages.slice(0, count), requests = inRequests(passages, offer.batchSize), sizes = new Map<number, number>();
  const size = (count: number) => { if (!sizes.has(count)) sizes.set(count, JSON.stringify(bodyFor(offer, Array.from({ length: count }, () => ({ text: "" })))).length); return sizes.get(count)!; };
  return { requests: requests.length, total: passages.reduce((sum, { text }) => sum + JSON.stringify(text).length - 2, requests.reduce((sum, request) => sum + size(request.length), 0)) };
}

/** The passages of each request, in order. One that Jev refused before goes alone, so that it takes no others with it. */
export function inRequests(passages: OfferedPassage[], batchSize: number): OfferedPassage[][] {
  const requests: OfferedPassage[][] = [];
  let open: OfferedPassage[] | undefined;
  for (const passage of passages) {
    if (passage.alone || !open || open.length >= batchSize) requests.push(open = []);
    open.push(passage);
    if (passage.alone) open = undefined;
  }
  return requests;
}

export class JevClient {
  constructor(private readonly apiKey: string, readonly model: string, readonly batchSize = 1, private readonly transport: JevTransport = defaultTransport) {}

  /**
   * Send one request, once. This is the only place text leaves for Jev, and `Checks` is its only caller.
   * The request leaves before this returns, so nothing can change between the caller's last look and the sending.
   */
  async ask(offer: Offer, passages: OfferedPassage[]): Promise<{ scores: Map<string, Score>; invalid?: JevRefused; inputTokens: number }> {
    if (!this.apiKey.trim()) throw new Error("TypeSafe API key is not configured.");
    // Obsidian's network layer sends a request again by itself when a connection it used before drops. On
    // HTTP/1.1 a connection for each request prevents that. On HTTP/2, which Jev speaks, nothing we can set does.
    const headers = { "Content-Type": "application/json", Connection: "close", Authorization: `Bearer ${this.apiKey}` };
    let response: Awaited<ReturnType<JevTransport["post"]>>;
    try { response = await this.transport.post(ENDPOINT, headers, bodyFor(offer, passages)); }
    catch (error) { throw new Error(`The request to Jev failed (${error instanceof Error ? error.message : String(error)}). Its passages may have arrived. Check your internet connection.`); }
    const { status, json } = response;
    if (status === 429) throw new JevBusy("Jev refused passages: too many requests (429). Wait a minute, then check again.");
    if (status === 529) throw new JevBusy("Jev refused passages: it is overloaded (529). Wait a minute, then check again.");
    if (status === 401 || status === 403) throw new Error(`Jev authentication failed (${status}). Check the TypeSafe API key in settings.`);
    if (status === 422) throw new JevRefused("Jev rejected the request (422). If it rejects them all, check the Jev model in settings.");
    if (status < 200 || status >= 300) throw new JevRefused(`Jev request failed (${status}).`);
    const answers = json && typeof json === "object" ? (json as JevResponse).answers : undefined;
    if (!answers || typeof answers !== "object") throw new JevRefused("Jev sent something that is not a readable answer.");
    // One bad answer must not lose the good ones that came with it.
    const scores = new Map<string, Score>(); let invalid: JevRefused | undefined;
    passages.forEach(({ key }, index) => {
      try { scores.set(key, scoreFrom(answers, offer.asked.criteria, passages.length === 1 ? "" : `p${100 + index}.`)); }
      catch (error) { invalid ??= new JevRefused((error as Error).message); }
    });
    return { scores, invalid, inputTokens: (json as JevResponse).usage?.input_tokens ?? 0 };
  }
}

/** The judgement in one passage's answers. */
function scoreFrom(answers: JevResponse["answers"], criteria: QueryCriteria, prefix: string): Score {
  const scores: Record<string, number> = {};
  const score = (id: string): number => {
    const value: unknown = answers[prefix + id]?.noul;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) throw new Error(`Jev returned an invalid score for “${id}”.`);
    return scores[id] = value;
  };
  if (criteria.mode === "generic") return { score: score("relevant"), contribution: "other", scores };
  const best = Math.max(score("definition"), score("condition"), score("distinction")), choice = answers[`${prefix}contribution`]?.choice;
  if (!["definition", "condition", "distinction", "other"].includes(choice ?? "")) throw new Error("Jev returned an invalid contribution choice.");
  return { score: best, contribution: choice as Contribution, scores };
}
