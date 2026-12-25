import { isAgainst, repeats } from "./against";
import type { Checks } from "./check";
import { readContext, span, type ContextReader } from "./context";
import { beforeMark, type Asker, type Kept, type PrivateNotes } from "./private-notes";
import { MAX_CANDIDATES, MAX_CONTEXT_CHARS } from "./limits";
import { displayText } from "./markdown";
import type { RetrievalResult } from "./retrieval";
import { askedKey, type Scopes } from "./scope";
import { ScoresUnreadable, type ScoreCache } from "./score-cache";
import { changedKey, modelText, olderScoreKeys, scoreKey, textsBefore } from "./score-identity";
import type { Block, Candidate, Contribution, Judgement, Offer, OfferedPassage, QueryResult, QuerySpec, QueryStats, Score, Scoped } from "./types";
import { checkSignal } from "./work";

const MAX_PASSAGE_CHARS = 24_000;
const CONTRIBUTION_ORDER: Record<Contribution, number> = { definition: 0, condition: 1, distinction: 2, other: 3 };

/** Local retrieval: the shortlist a question is judged from. `LocalRetrieval.search` in production. */
export type Retrieval = (question: string, blocks: Block[], limit: number, signal?: AbortSignal, notes?: ReadonlySet<string>) => RetrievalResult | Promise<RetrievalResult>;

/** Of overlapping passages one is judged. One the reader placed wins, or a new neighbour could take it from them. */
function dedupeCandidates(candidates: Candidate[], placed: ReadonlySet<string>): Candidate[] {
  const selected: Candidate[] = [];
  const ranges = new Map<string, Candidate[]>();
  // Score first so a broad ancestor cannot hide a better focused child.
  const ranked = [...candidates].sort((a, b) => Number(placed.has(b.id)) - Number(placed.has(a.id)) || (b.retrievalScore ?? b.lexicalScore) - (a.retrievalScore ?? a.lexicalScore) || span(a) - span(b) || a.id.localeCompare(b.id));
  for (const candidate of ranked) {
    const file = ranges.get(candidate.path) ?? [];
    let low = 0, high = file.length;
    while (low < high) { const mid = (low + high) >>> 1; if (file[mid].lineStart < candidate.lineStart) low = mid + 1; else high = mid; }
    if ((low > 0 && file[low - 1].lineEnd >= candidate.lineStart) || (low < file.length && file[low].lineStart <= candidate.lineEnd)) continue;
    file.splice(low, 0, candidate);
    ranges.set(candidate.path, file);
    selected.push(candidate);
  }
  return selected;
}

/**
 * Answers a question from the notes and from the scores that are there. It sends nothing: a result says what a
 * check would send, and only `Checks` can carry that out.
 */
export class QueryEngine {
  /** Which reading of a context note 0.4.0 scored passages beside, by the note as it is now. */
  private readonly contextsBefore = new Map<string, string[]>();

  constructor(
    /** The model and request size a check would use. Null without a key. */
    private readonly jev: { model: string; batchSize: number } | null,
    private readonly getBlocks: () => Block[],
    private readonly retrieve: Retrieval,
    private readonly getSourceBlocks: ContextReader,
    /** Model and request shape: what a score is good for. See `scoreNamespace`. */
    private readonly namespace: string,
    private readonly scoreCache: (Pick<ScoreCache, "get" | "set"> & Partial<Pick<ScoreCache, "getMany">>) | undefined,
    private readonly checks: Pick<Checks, "answers" | "underWay" | "refused">,
    /** What Jev may not read. Not optional: an engine that does not know would offer it. */
    private readonly privacy: Pick<PrivateNotes, "passage" | "question">,
    /** Where a question may look. Not optional: an engine that does not know would answer from the whole vault. */
    private readonly scopes: Pick<Scopes, "look">,
  ) {}

  /** `from` is the note that asks: a question in a private note is private. */
  async run(spec: QuerySpec, candidateLimit: number, limit: number, threshold: number, signal?: AbortSignal, placed: ReadonlySet<string> = new Set(), from?: Asker): Promise<QueryResult> {
    checkSignal(signal);
    const { jev } = this, corpus = this.getBlocks(), windowLimit = Math.min(MAX_CANDIDATES, Math.max(1, candidateLimit));
    let context: string, oldContext: string;
    try { ({ context, oldContext } = await readContext(spec.contextPaths, this.getSourceBlocks)); }
    catch (error) { return { status: "error", candidates: [], judgements: [], error: error instanceof Error ? error.message : String(error) }; }
    checkSignal(signal);
    if (context.length > MAX_CONTEXT_CHARS) return { status: "error", candidates: [], judgements: [], error: `Selected context is ${context.length.toLocaleString()} characters; the limit is ${MAX_CONTEXT_CHARS.toLocaleString()}. Choose specific blocks or sections, or remove context notes.` };
    // Nothing waits between this look and the count, so both are of the same moment.
    const look = spec.scope && this.scopes.look(spec.scope), notes = look?.notes, inScope = (block: Block) => !notes || notes.has(block.path);
    const searchable = notes ? corpus.reduce((count, block) => count + Number(inScope(block)), 0) : corpus.length;
    const scope: Scoped | undefined = look && { ...look, passages: searchable, ofPassages: corpus.length };
    const retrieval = notes && !searchable ? { candidates: [] } : await this.retrieve(spec.question, corpus, windowLimit, signal, notes);
    checkSignal(signal);
    const closed = jev ? await this.privacy.question(spec, context, from === undefined ? [] : [from]) : undefined;
    // `question` looked at every changed note, and nothing waits between that and these answers.
    const keeps = (block: Block): Kept | undefined => this.privacy.passage(block.path, modelText(block));
    const kept = new Map<string, Kept>();
    if (jev) for (const block of [...retrieval.candidates, ...corpus.filter(block => block.before && inScope(block))]) { const why = keeps(block); if (why) kept.set(block.id, why); }
    checkSignal(signal);
    let unread = false;
    const read = async (wanted: string[]) => { const { scores, complete } = await this.readScores(wanted); unread ||= !complete; return scores; };
    // An edited passage that was judged holds its place, though its new words may not match the question so well.
    const edited = jev ? corpus.filter(block => block.before && inScope(block) && !kept.has(block.id)) : [], { known, changed } = await this.judgedBefore(spec, edited, context, read);
    checkSignal(signal);
    const matched = new Set(retrieval.candidates.map(({ id }) => id)), shortlist = [...retrieval.candidates, ...edited.filter(({ id }) => changed.has(id) && !matched.has(id)).map(block => ({ ...block, lexicalScore: 0 }))];
    const found = dedupeCandidates(shortlist, new Set([...placed, ...known])), candidates = isAgainst(spec.criteria) ? found.filter(block => !repeats(spec.question, block)) : found;
    const facts = { searchable, shortlisted: shortlist.length, overlapRemoved: shortlist.length - candidates.length,
      windowLimit, truncated: retrieval.truncated ?? false, contextChars: context.length, threshold };
    const none = { checked: 0, skipped: 0, unjudged: 0, changed: 0, passed: 0, private: 0, privateNotes: 0, held: 0 };
    if (!candidates.length) return { status: "empty", candidates, judgements: [], stats: { ...facts, ...none }, selection: jev ? "jev" : "local", scope, corpus, closed, keeps, warning: retrieval.warning,
      ...(notes ? { error: notes.size ? "No matching passages in these notes. Search the whole vault, or try a broader question." : "No note fits, so nothing was searched. The whole vault was not searched instead." } : {}) };
    const show = spec.limit ?? limit, within = (ranked: Judgement[]) => ({ judgements: ranked.slice(0, show), beyondLimit: ranked.slice(show) });
    const ranked = [...candidates].sort((a, b) => localScore(b) - localScore(a) || a.id.localeCompare(b.id));
    const localMatch = (candidate: Candidate): Judgement => ({ candidate, score: localScore(candidate), contribution: "other", scores: {} });
    if (!jev) return { status: "ready", selection: "local", scope, corpus, candidates, stats: { ...facts, ...none }, ...within(ranked.map(localMatch)),
      warning: [retrieval.warning, isAgainst(spec.criteria) ? "With a Jev API key in settings, Jev can judge them too." : "Local matches. Add a Jev API key in settings to select and order passages by how well they answer your question."].filter(Boolean).join(" ") };

    // From here on, a passage is its text: a text that stands in two notes is one passage to Jev, with one score.
    const open = candidates.filter(({ id }) => !kept.has(id)), own = candidates.filter(({ id }) => kept.has(id)), marked = own.filter(({ id }) => kept.get(id)!.marked);
    const judgeable = open.filter(candidate => displayText(candidate).length <= MAX_PASSAGE_CHARS), skipped = open.length - judgeable.length;
    const keys = new Map(judgeable.map(candidate => [candidate, scoreKey(this.namespace, spec, candidate, context)]));
    const stored = await read([...keys.values()]);
    checkSignal(signal);
    // Scores of 0.4.0 stand under an older name. Store them under the present one, so that they are found at once.
    for (const [candidate, score] of await this.olderScores(spec, judgeable.filter(candidate => !stored.has(keys.get(candidate)!)), oldContext, read)) {
      stored.set(keys.get(candidate)!, score);
      await this.scoreCache?.set(keys.get(candidate)!, score);
    }
    // Edited before a restart: what it said then is not known now, but its score was kept under what it says now.
    const missing = judgeable.filter(candidate => !stored.has(keys.get(candidate)!) && !changed.has(candidate.id)), older = await read(missing.map(candidate => changedKey(this.namespace, spec, candidate, context)));
    for (const candidate of missing) { const score = older.get(changedKey(this.namespace, spec, candidate, context)); if (score) changed.set(candidate.id, score); }
    checkSignal(signal);
    // What Jev said about a private passage orders nothing. That it read the text is a fact the reader needs.
    // The mark can stand in the passage itself, so it is also looked for as it read before that.
    const names = new Map(own.map(candidate => [candidate, [...new Set([candidate, ...candidate.before ?? [], ...unmarked(candidate)].map(version => scoreKey(this.namespace, spec, version, context))), changedKey(this.namespace, spec, candidate, context)]]));
    const said = await read([...names.values()].flat()), readBefore = new Set(own.filter(candidate => names.get(candidate)!.some(key => said.has(key) || this.checks.answers.has(key))).map(({ id }) => id));
    checkSignal(signal);
    const best = spec.criteria.mode === "default" ? (a: Judgement, b: Judgement) => CONTRIBUTION_ORDER[a.contribution] - CONTRIBUTION_ORDER[b.contribution] || byScore(a, b) : byScore;
    const question = askedKey(spec);
    const unjudgedMatch = (candidate: Candidate): Judgement => ({ ...localMatch(candidate), ...(kept.has(candidate.id) ? { kept: kept.get(candidate.id)!, ...(readBefore.has(candidate.id) ? { readBefore: true } : {}) } : { unjudged: true }) });
    const build = (): QueryResult => {
      const accepted: Judgement[] = [], belowThreshold: Judgement[] = [], unjudged: Judgement[] = [], waiting = new Map<string, OfferedPassage>();
      let checked = 0, held = 0;
      for (const candidate of candidates) {
        if (kept.has(candidate.id)) { unjudged.push(unjudgedMatch(candidate)); continue; }
        const key = keys.get(candidate), score = key === undefined ? undefined : this.checks.answers.get(key) ?? stored.get(key), older = score ? undefined : changed.get(candidate.id);
        if (score) { stored.set(key!, score); checked++; }
        if (score ?? older) ((score ?? older)!.score >= threshold ? accepted : belowThreshold).push({ ...(score ?? older)!, candidate, ...(older ? { changed: true } : {}) });
        else unjudged.push(unjudgedMatch(candidate));
        if (score || key === undefined) continue;
        if (older) held++;
        if (!waiting.has(key) && !this.checks.underWay.has(key)) waiting.set(key, { key, path: candidate.path, text: modelText(candidate), ...(this.checks.refused.has(key) ? { alone: true } : {}) });
      }
      const stats: QueryStats = { ...facts, checked, skipped, private: marked.length, privateNotes: new Set(marked.map(({ path }) => path)).size, held: own.length - marked.length, unjudged: open.length - checked - skipped, changed: held, passed: accepted.length };
      // What Jev refused goes last, the most refused at the end, so that it cannot stop the others again.
      const refusals = ({ key }: OfferedPassage) => this.checks.refused.get(key) ?? 0;
      const offer: Offer | undefined = waiting.size && !closed ? { question, asked: { question: spec.question, criteria: spec.criteria, contextPaths: spec.contextPaths }, context, model: jev.model, batchSize: jev.batchSize, passages: [...waiting.values()].sort((a, b) => refusals(a) - refusals(b)), scoresUnread: unread, ...(spec.scope ? { scope: spec.scope } : {}) } : undefined;
      const warning = [retrieval.warning, skipped && `${skipped} passage${skipped === 1 ? " is" : "s are"} too long for Jev to judge.`].filter(Boolean).join(" ") || undefined;
      const found = { scope, corpus, candidates, belowThreshold: belowThreshold.sort(byScore), stats, warning, offer, closed, keeps, update: build };
      if (!accepted.length && !belowThreshold.length) return { ...found, status: "ready", selection: "local", ...within(ranked.map(unjudgedMatch)) };
      // Something Jev did not judge is still a match to read, so only a complete check can come up empty.
      if (!accepted.length && !unjudged.length) return { ...found, status: "empty", selection: "jev", judgements: [], error: "No passages met the minimum score. Broaden the question or lower its threshold." };
      // Matches Jev has not judged follow the ones it has, so a check of a few passages never leaves less to read than no check.
      return { ...found, status: "ready", selection: "jev", ...within([...accepted.sort(best), ...unjudged]) };
    };
    return build();
  }

  /** Of these edited passages, those that Jev judged: as they are now (`known` only), or as they were before (`changed`, with that score). */
  private async judgedBefore(spec: QuerySpec, edited: Block[], context: string, read: (keys: string[]) => Promise<Map<string, Score>>): Promise<{ known: string[]; changed: Map<string, Score> }> {
    const known: string[] = [], changed = new Map<string, Score>();
    const keys = edited.map(block => [block, ...block.before!].flatMap(version => [scoreKey(this.namespace, spec, version, context), changedKey(this.namespace, spec, version, context)]));
    const scores = await read([...new Set(keys.flat())]);
    for (const [i, block] of edited.entries()) {
      const at = keys[i].findIndex(key => this.checks.answers.has(key) || scores.has(key)), score = this.checks.answers.get(keys[i][at]) ?? scores.get(keys[i][at]);
      if (!score) continue;
      known.push(block.id);
      if (!at) continue; // Judged as it is now.
      changed.set(block.id, score);
      if (at > 1) await this.scoreCache?.set(keys[i][1], score); // Under its present words, so that a restart finds it.
    }
    return { known, changed };
  }

  /** Scores 0.4.0 or older stored for these passages, under the text as it was before block IDs were added. */
  private async olderScores(spec: QuerySpec, missing: Candidate[], oldContext: string, read: (keys: string[]) => Promise<Map<string, Score>>): Promise<Map<Candidate, Score>> {
    const found = new Map<Candidate, Score>();
    if (!this.scoreCache || !missing.length) return found;
    const look = async (candidates: Candidate[], context: string) => {
      const keys = candidates.map(candidate => olderScoreKeys(this.namespace, spec, candidate, context)), scores = await read(keys.flat());
      candidates.forEach((candidate, i) => { const value = keys[i].map(key => scores.get(key)).find(Boolean); if (value) found.set(candidate, value); });
    };
    let contexts = this.contextsBefore.get(oldContext) ?? textsBefore(oldContext);
    // A context note can have read in many ways, and is long. A few passages show which way it was.
    if (contexts.length > 4) {
      const [likely, probe] = [contexts.slice(0, 4), missing.slice(0, 8)];
      for (const context of contexts) { await look(probe, context); if (found.size) { likely.unshift(context); break; } }
      contexts = [...new Set(likely)];
    }
    if (this.contextsBefore.size >= 8) this.contextsBefore.clear();
    this.contextsBefore.set(oldContext, contexts);
    for (const context of contexts) await look(missing.filter(candidate => !found.has(candidate)), context);
    return found;
  }

  private async readScores(keys: string[]): Promise<{ scores: Map<string, Score>; complete: boolean }> {
    const scores = new Map<string, Score>();
    if (!this.scoreCache || !keys.length) return { scores, complete: true };
    try {
      if (this.scoreCache.getMany) return { scores: await this.scoreCache.getMany(keys), complete: true };
      await Promise.all(keys.map(async key => { const value = await this.scoreCache!.get(key); if (value) scores.set(key, value); }));
      return { scores, complete: true };
    } catch (error) {
      if (error instanceof ScoresUnreadable) return { scores: error.found, complete: false };
      throw error;
    }
  }

}

function unmarked(block: Block): Block[] {
  const headingPath = block.headingPath.map(heading => beforeMark(heading)[0] ?? heading), text = displayText(block), texts = beforeMark(text);
  return texts.length || headingPath.some((heading, i) => heading !== block.headingPath[i]) ? [text, ...texts].map(text => ({ ...block, headingPath, text, renderText: undefined })) : [];
}
const localScore = (candidate: Candidate): number => candidate.retrievalScore ?? candidate.lexicalScore;
const byScore = (a: Judgement, b: Judgement): number => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id);
