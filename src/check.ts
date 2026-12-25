import { parseMarkdown } from "./markdown";
import { ANSWER_SECONDS, inRequests, JevBusy, JevRefused, type JevClient } from "./jev";
import { modelText } from "./score-identity";
import type { Asker, Asking, Kept } from "./private-notes";
import type { Offer, OfferedPassage, Score } from "./types";

/**
 * Requests to Jev at one time, for all questions together. On HTTP/1.1 the network layer opens six connections to one
 * place and keeps other requests until one is free. Those would leave later, after a Stop or a change of the notes.
 */
const SIMULTANEOUS = 6;
/** How often a request goes again when Jev is busy. The offer states this number. */
export const MORE_TRIES = 2;
const FULL = `Jev has not answered ${SIMULTANEOUS} earlier requests, and no more can be on their way at one time. A new check can start when one of them is answered or fails. If that takes too long, quit Obsidian and open it again.`;
const ANSWER_MS = ANSWER_SECONDS * 1000;
/** Obsidian draws a query block again after an edit near it. For this long, a question that no view asks may only be between two drawings. */
const REDRAW_MS = 400;
/** Answers kept in memory: enough for ten full questions. The rest are in the score cache. */
const MAX_ANSWERS = 10_000;

/** The notes as they are now, with what is typed and not saved yet. Read just before every request. */
export interface Now {
  /** What each open view asks now. */
  asked(): Promise<Array<Asking | undefined>>;
  /** Undefined while an editor holds something else than the saved note. */
  context(paths: string[]): Promise<string | undefined>;
  /** Why nothing of this offer may go: a part of the question is private now. `askers`: all who ask it now. Looks at every note that changed, so ask it first. */
  closed(offer: Offer, askers: Asker[]): Promise<Kept | undefined>;
  /** Why this passage may not go, in a note that reads like this. Right only directly after `closed`. */
  kept(passage: OfferedPassage, texts: string[]): Kept | undefined;
  /** Whether this note, which reads like this, still is where the question looks. */
  inScope(offer: Offer, path: string, texts: string[]): boolean;
  /** The text on the disk and each other text in an open editor, or undefined when the note is gone or in a skipped folder. */
  note(path: string): Promise<string[] | undefined>;
  save(key: string, score: Score): Promise<void>;
}

/** What a check does, or did. It goes on counting while late answers come. */
export interface CheckReport {
  /** Passages the reader let go, and those that have an answer. */
  total: number; answered: number;
  /** Passages that were not sent because their text changed or went away after the reader saw it. */
  changed: number;
  /** Passages that were not sent because their note became private after the reader saw them. */
  kept: number;
  /** The same, but held back: a note they link to or repeat became private. */
  held: number;
  requests: number; repeats: number; inputTokens: number; requestMs: number;
  startedAt: number;
  /** Passages of the requests that Jev refused. */
  refused: OfferedPassage[]; refusals: number;
  /** Why the check ended before every passage was sent. */
  reason?: string;
  over: boolean;
}
interface Run { offer: Offer; report: CheckReport; /** The passages of each note, by each text it had when they were read last. */ notes: Map<string, Map<string, Set<string>>>; /** Refused passages that count as refused. */ blamed: Set<string> }

/**
 * The only thing that sends text to Jev, and it sends only from here: one press, one check, one time.
 *
 * A check holds what was on the screen in memory. Just before each request it reads the notes again. What still
 * reads the same is sent; what does not is left out, and the question offers it again in its new form. Nothing is
 * stored about a press, so nothing remains that could send later: not after an edit, a sync, a restart or an error.
 *
 * Until 0.5.0 an open question sent whatever matched it. Test builds of 0.5.0 stored a permission instead. In three
 * rounds of tests it did not stay true while notes, settings, disk, network and time changed.
 */
export class Checks {
  /** Goes up with every change to the notes, the settings or the open views, so a look at them can be known to be old. */
  revision = 0;
  /** What Jev answered in this session, by score key. */
  readonly answers = new Map<string, Score>();
  /** Passages at Jev without an answer, by score key, with their question. */
  readonly underWay = new Map<string, string>();
  /** How often Jev refused a passage in this session, by score key. */
  readonly refused = new Map<string, number>();
  private readonly runs = new Map<string, Run>();
  private readonly last = new Map<string, CheckReport>();
  private client: JevClient | null = null;
  private active = 0;
  /** Of the active requests, those that took too long. They keep their connection until they end. */
  private late = 0;
  private limit = SIMULTANEOUS;
  private throttled = -Infinity;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly now: Now, private readonly changed: (question: string) => void, private readonly sleep = (ms: number) => new Promise<void>(resolve => { window.setTimeout(resolve, ms); })) {}

  /** The check of this question that runs now, or the last one. */
  report(question: string): Readonly<CheckReport> | undefined { return this.last.get(question); }
  running(question: string): boolean { return this.runs.has(question); }
  underWayFor(question: string): number { let count = 0; for (const asked of this.underWay.values()) if (asked === question) count++; return count; }

  /** The key, model or request size changed, or the plugin closes. Whatever has not left does not leave. */
  use(client: JevClient | null): void {
    this.client = client; this.revision++;
    for (const run of [...this.runs.values()]) this.end(run, "The Jev settings changed.");
  }

  /** The reader pressed “Check”. False when nothing was started: a check of this question runs, or the settings are not those shown. */
  start(offer: Offer, count: number): boolean {
    const { client } = this;
    if (this.running(offer.question) || client?.model !== offer.model || client.batchSize !== offer.batchSize) return false;
    const passages = offer.passages.slice(0, count).filter(({ key }) => !this.answers.has(key) && !this.underWay.has(key));
    if (!passages.length) return false;
    const report: CheckReport = { total: passages.length, answered: 0, changed: 0, kept: 0, held: 0, requests: 0, repeats: 0, inputTokens: 0, requestMs: 0, startedAt: Date.now(), refused: [], refusals: 0, over: false };
    const run: Run = { offer, report, notes: new Map(), blamed: new Set() };
    if (!this.runs.size) this.limit = SIMULTANEOUS;
    this.runs.set(offer.question, run); this.last.set(offer.question, report);
    void Promise.all(inRequests(passages, offer.batchSize).map(request => this.carry(run, client, request))).then(() => this.end(run), (error: unknown) => this.end(run, message(error)));
    this.changed(offer.question);
    return true;
  }

  /** Nothing more leaves for this question. What is under way cannot be called back; its answers are used. */
  stop(question: string): void { this.end(this.runs.get(question), "You stopped the check."); }

  private end(run: Run | undefined, reason?: string): void {
    if (!run || run.report.over) return;
    run.report.over = true; run.report.reason = reason;
    this.runs.delete(run.offer.question);
    this.changed(run.offer.question);
  }

  /** One request, and its repeats. Every repeat passes the same look at the notes. */
  private async carry(run: Run, client: JevClient, request: OfferedPassage[]): Promise<void> {
    const { report } = run;
    let age = () => 0;
    for (let attempt = 0; ; attempt++) {
      if (this.late >= this.limit) { this.end(run, FULL); return; }
      const release = await this.slot();
      let posted = false;
      try {
        // A check that ended gives its turn to others at once.
        if (report.over) return;
        const going = await this.unchanged(run, request);
        // From here to the request nothing waits, so nothing can change in between.
        if (report.over || !going.length) return;
        if (window.navigator.onLine === false) { this.end(run, "This device is offline."); return; }
        if (!attempt) age = stopwatch();
        else if (age() >= ANSWER_MS) { this.end(run, "Jev was busy for too long."); return; }
        else report.repeats++;
        posted = true;
        const outcome = await this.send(run, client, going, ANSWER_MS - age(), release);
        if (!outcome || report.over) return;
        if (!(outcome instanceof JevBusy) || attempt === MORE_TRIES) { this.end(run, outcome.message); return; }
        request = going;
      } finally { if (!posted) release(); }
      this.throttle();
      // Spread, so that requests refused together do not return together.
      await this.sleep(1000 * 2 ** attempt * (0.5 + Math.random() / 2));
      if (report.over) return;
    }
  }

  /** Post now. Resolves with the fault, or with nothing when all is well. When the time is over the check ends, and an answer after that is still used. */
  private send(run: Run, client: JevClient, passages: OfferedPassage[], ms: number, release: () => void): Promise<Error | undefined> {
    const { offer, report } = run, { question } = offer, elapsed = stopwatch();
    let late = false;
    for (const { key } of passages) this.underWay.set(key, question);
    report.requests++;
    const settled = client.ask(offer, passages).then(({ scores, invalid, inputTokens }) => {
      report.answered += scores.size; report.inputTokens += inputTokens; report.requestMs += elapsed();
      for (const [key, score] of scores) {
        this.answers.set(key, score); this.refused.delete(key);
        this.now.save(key, score).catch((error: unknown) => console.warn("Qualitative Query: a score was not saved", error));
      }
      while (this.answers.size > MAX_ANSWERS) this.answers.delete(this.answers.keys().next().value!);
      return invalid;
    }).catch((error: unknown) => error instanceof Error ? error : new Error(String(error))).then(fault => {
      if (fault instanceof JevRefused) { report.refused.push(...passages.filter(({ key }) => !this.answers.has(key))); report.refusals++; }
      this.blame(run);
      return fault;
    }).finally(() => {
      for (const { key } of passages) this.underWay.delete(key);
      if (late) this.late--;
      release();
      this.changed(question);
    });
    this.changed(question);
    return new Promise(resolve => {
      const timer = window.setTimeout(() => {
        late = true; this.late++; this.end(run, `Jev did not answer in ${ANSWER_SECONDS} seconds.`);
        if (this.late >= this.limit) for (const other of [...this.runs.values()]) this.end(other, FULL);
        resolve(undefined);
      }, Math.max(0, ms));
      void settled.then(fault => { window.clearTimeout(timer); resolve(fault); });
    });
  }

  /**
   * Remember what Jev refused, so that the next offer puts it last, each passage in a request of its own. Else one
   * passage that Jev always refuses would stop every check at the same place.
   */
  private blame({ report, blamed }: Run): void {
    // Several refusals and no answer at all: the fault is not in these passages.
    const theirs = report.answered > 0 || report.refusals < 2;
    for (const { key } of report.refused) {
      if (theirs === blamed.has(key)) continue;
      const count = (this.refused.get(key) ?? 0) + (theirs ? 1 : -1);
      if (theirs) blamed.add(key); else blamed.delete(key);
      if (count > 0) this.refused.set(key, count); else this.refused.delete(key);
    }
  }

  /** Those of these passages that may go: the question, its context and their own text read as they did on the screen. */
  private async unchanged(run: Run, request: OfferedPassage[]): Promise<OfferedPassage[]> {
    for (;;) {
      const { revision } = this;
      const reason = await this.whatChanged(run.offer);
      const { same, kept, held } = reason ? { same: [], kept: 0, held: 0 } : await this.stillThere(run, request);
      if (run.report.over) return [];
      if (revision !== this.revision) continue; // Something changed while we looked. Look again.
      if (reason) { this.end(run, reason); return []; }
      run.report.kept += kept; run.report.held += held;
      run.report.changed += request.length - same.length - kept - held;
      return same.filter(({ key }) => !this.answers.has(key) && !this.underWay.has(key));
    }
  }

  private async whatChanged(offer: Offer): Promise<string | undefined> {
    const { question, asked, context } = offer;
    // Who asks this now decides both: whether it may go on, and which notes its words came from.
    const whoAsks = async () => (await this.now.asked()).flatMap(asking => asking?.question === question ? [asking.asker] : []);
    let askers = await whoAsks();
    if (!askers.length) {
      await new Promise(resolve => { window.setTimeout(resolve, REDRAW_MS); });
      askers = await whoAsks();
      if (!askers.length) return "The question changed or was closed.";
    }
    try {
      const closed = await this.now.closed(offer, askers);
      if (closed) return `Jev cannot check this question, because ${closed.why}.`;
      return await this.now.context(asked.contextPaths) === context ? undefined : "A context note changed.";
    }
    catch (error) { return message(error); }
  }

  private async stillThere(run: Run, request: OfferedPassage[]): Promise<{ same: OfferedPassage[]; kept: number; held: number }> {
    const { notes } = run, same: OfferedPassage[] = [];
    let kept = 0, held = 0;
    for (const passage of request) {
      const texts = await this.now.note(passage.path).catch(() => undefined);
      if (!texts) continue;
      const why = this.now.kept(passage, texts);
      if (why) { if (why.marked) kept++; else held++; continue; }
      if (!this.now.inScope(run.offer, passage.path, texts)) continue;
      const read = notes.get(passage.path), note = new Map(texts.map(text => [text, read?.get(text) ?? new Set(parseMarkdown(passage.path, text).map(modelText))]));
      notes.set(passage.path, note);
      if ([...note.values()].every(passages => passages.has(passage.text))) same.push(passage);
    }
    return { same, kept, held };
  }

  private slot(): Promise<() => void> {
    let held = true;
    const release = () => { if (held) { held = false; this.active--; this.next(); } };
    return new Promise(resolve => { this.queue.push(() => { this.active++; resolve(release); }); this.next(); });
  }
  private next(): void { while (this.active < this.limit && this.queue.length) this.queue.shift()!(); }

  /** Jev is busy: half as many requests at one time. Refusals that come together count once. */
  private throttle(): void {
    const now = performance.now();
    if (now - this.throttled >= 1000) this.limit = Math.max(1, Math.floor(this.limit / 2));
    this.throttled = now;
  }
}

/** Milliseconds since now. A device that sleeps can stop one clock, and a person can set the other. */
function stopwatch(): () => number {
  const steady = performance.now(), wall = Date.now();
  return () => Math.max(performance.now() - steady, Date.now() - wall);
}
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** Whether a note still holds this query block. Obsidian does not say when the text of a block it drew went away. */
export function holdsBlock(note: string, source: string): boolean {
  const plain = (text: string) => text.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/^[\s>]+/, "").trimEnd());
  const lines = plain(note), block = source === "" ? [] : plain(source);
  return lines.some((line, at) => /^(?:`{3,}|~{3,})(?:qualitative-query|qq)$/.test(line) && block.every((text, i) => lines[at + 1 + i] === text) && /^(?:`{3,}|~{3,})$/.test(lines[at + 1 + block.length] ?? "```"));
}
