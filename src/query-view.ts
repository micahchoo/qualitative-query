import { MarkdownRenderChild, Notice, TFile, type App } from "obsidian";
import { findings, isAgainst } from "./against";
import { Answers, type Asked } from "./answers";
import { editChoices, inclusionFor, moveEdit, questionKey, readChoices, refKey, updateChoices, type ChoiceEdit, type Choices, type Review } from "./manual-selection";
import { offerNote, openInFront, watchTyping } from "./open-note";
import { bakeNote, PendingSave } from "./bake";
import { parseQuery, QUERY_FENCE, resolveContext } from "./query";
import { ResultPanel, type PanelActions } from "./render";
import type { Sending } from "./send-request";
import { displayText } from "./markdown";
import type { ShownPassage } from "./selection";
import { ViewState } from "./view-state";
import { holdsBlock, type CheckReport, type Checks } from "./check";
import type { QueryEngine } from "./engine";
import type { VaultIndex } from "./indexer";
import type { NoteTexts } from "./note-texts";
import { askedKey, sameQuestion, type Scopes } from "./scope";
import type { Place } from "./scope-line";
import type { AnswerNow } from "./news";
import type { Reading } from "./news-line";
import type { ReadMarks } from "./read-marks";
import type { Settings } from "./settings";
import type { Origin } from "./origins";
import type { Asking } from "./private-notes";
import type { Judgement, Offer, QueryResult, QuerySpec } from "./types";

/** What a view reads from the plugin. The plugin is one; a test can be another. */
export interface QueryViewHost {
  app: App;
  settings: Settings;
  index: VaultIndex;
  engine: QueryEngine;
  /** Null when no Jev key is set: the view says so and shows local matches. */
  client: object | null;
  texts: Pick<NoteTexts, "read">;
  scopes: Pick<Scopes, "words">;
  /** What the reader marked as read. */
  marks: Pick<ReadMarks, "news" | "mark" | "canUndo" | "takeBack">;
  /** Sends passages to Jev, for a press and for nothing else. */
  checks: Checks;
  /** Read again the notes that could not be read, then update every open question. */
  readAgain(): Promise<void>;
  /** The saved selections of this question note, newest first. */
  savedFrom(path: string): TFile[];
  /** Show what would change in one of them. */
  openRefresh(saved: TFile): void;
  /** Write the private mark in this note. Says what was done, or why not. */
  keepPrivate(path: string): Promise<string>;
  stopped: boolean;
  views: Set<QueryView>;
  autoViews: Map<string, QueryView>;
  /** Open these words, these rules and this place to try others. `text` is the note, with the choices about its passages. */
  tryWords(spec: QuerySpec, text: string, /** That note. */ from: string, /** For a sentence that the person holds for true, beside the question. */ against?: boolean): void;
  /** Put the question in this block of a note beside another one. */
  besideOther(path: string, block: string | undefined): Promise<void>;
  /** Change only the choices kept in a query note. Other views of that note pick them up; no question runs again. */
  writeChoices(file: TFile, update: (text: string) => string, from: QueryView): Promise<void>;
}

/** A question that stands in no note yet. It is read at each step, so an answer is always for the words that are typed then. */
export interface Draft {
  /** The note that a save would make now. */
  readonly path: string;
  readonly text: string;
  /** The question in it. Undefined when no words are typed. */
  readonly block: string | undefined;
  /** The note whose question these words began with. While it is private, they are too. */
  readonly from?: Origin;
  startEmpty(): void;
  /** Go on with a sentence that the person holds for true. */
  against(): void;
  /** Put these words beside another question. */
  beside(): void;
  write(update: (text: string) => string): void;
  /** What the view is waiting for, or null. */
  waiting(text: string | null): void;
  /** Notes, settings or scores changed, so what other wordings found can be old. */
  outdated(): void;
  /** A question that is not on the screen here has new scores. */
  scored(question: string): void;
  /** What stands on the screen changed. */
  drawn(): void;
  /** Nobody can see it now. A change of the notes is looked at when it is on the screen again, by `ask`. */
  readonly asleep: boolean;
}

/** A finished run with the reader's choices applied: everything the screen and a save read. */
interface Current { base: QueryResult; spec: QuerySpec; choices: Choices; review: Review; shown: ShownPassage[]; undo?: { key: string; after?: string } }
/** Answers come in groups. The list follows this often, so that it can be read meanwhile. */
const FOLLOW_MS = 500;
/** So long the passages wait for what the reader read before. Then they are shown without it. */
const LATE_MS = 400;
interface UnsavedEdit { spec: QuerySpec; edit: ChoiceEdit }
/** An action on the Selection, decided against the Selection as it is when its turn comes. */
type Decide = (now: Current) => ChoiceEdit | undefined | Promise<ChoiceEdit | undefined>;

/**
 * One rendered Question. Owns its run, its panel and the note writes it starts; what a change
 * means while a run or a save is in flight is `ViewState`'s decision.
 *
 * The reader's actions do not wait for any of that. They queue, each is applied to the result
 * of the one before, the screen follows at once, and the note is written behind them. Until
 * 0.4.0 an action was dropped when a write or a refresh was under way.
 */
export class QueryView extends MarkdownRenderChild {
  private readonly answers: Answers;
  private readonly state = new ViewState();
  private run?: AbortController;
  private panel?: ResultPanel;
  private current?: Current;
  private turn: Promise<void> = Promise.resolve();
  private unsaved: UnsavedEdit[] = [];
  private writing?: Promise<void>;
  /** The query note itself, so a rename does not lose it. */
  private note?: TFile;
  private readonly closing = new AbortController();
  /** A save that ran out of time, good only for the passages it was started with. */
  private retry?: { passages: string; save: () => Promise<TFile> };
  private statusFor?: string;
  private saving = false;
  /** Answers that came and are not on screen yet. */
  private following?: number;
  /** The check this view started. Its end is said aloud, because a screen reader does not see the button go. */
  private toldOf?: Readonly<CheckReport>;
  /** The question this view asks and where it looks, in the form `askedKey` gives. */
  question?: string;
  /** The reader widened the question in this view. Only here and only until it closes: the note goes on saying where to look. */
  private wide = false;
  /** Where the note says that the question looks, in words. */
  private where?: string;
  /** Whether the note held this query block when it was drawn. Another plugin can draw one that stands in no note. */
  private inNote = false;
  /** A mark is being written. */
  private marking = false;
  /** The storage of the marks was asked, and has not answered yet. */
  private late = false;

  constructor(
    private readonly plugin: QueryViewHost,
    el: HTMLElement,
    private readonly sourcePath: string,
    private readonly blockSource?: string,
    private readonly autoKey?: string,
    private readonly draft?: Draft,
  ) { super(el); this.answers = new Answers(plugin); }

  get path(): string { return this.draft?.path ?? this.note?.path ?? this.sourcePath; }

  onload(): void {
    this.plugin.views.add(this);
    void this.refresh();
  }

  invalidate(): void { this.draft?.outdated(); this.drop(); }
  private drop(): void { if (this.state.invalidate() === "abort") this.run?.abort(); }

  /** Other words are typed. What is on the screen answers the older ones until `ask` has a new answer. */
  typed(): void {
    this.plugin.checks.revision++;
    this.drop();
    // An error, or a panel that has nothing yet, is about the older words too.
    if (this.panel && !this.current) this.closePanel();
    this.panel?.older(this.older());
  }
  /** Ask with the words that are typed now. */
  ask(): Promise<void> { return this.find(); }

  /** The words that the passages on the screen answer, when those are not the words that are typed now. */
  readonly older = (on: QuerySpec | undefined = this.painted?.spec): string | undefined => {
    if (!this.draft || !on) return undefined;
    let now: string | undefined;
    try { now = this.draft.block === undefined ? undefined : answerKey(this.answers.read(this.draft).spec); } catch { /* A context note went away. */ }
    return now === answerKey(on) ? undefined : on.question;
  };
  /** What the rows on the screen show. A newer answer is `current` a moment before its rows are there. */
  private painted?: Current;

  /** An error stands on the screen, and no answer. */
  get failed(): boolean { return this.panel !== undefined && this.broken; }
  private broken = false;
  /** The answer on the screen is from before a change of the notes. A newer one is on its way. */
  private behind = false;
  /** The answer, when it is also that of the notes as they are now. */
  get fresh(): readonly ShownPassage[] | undefined { return this.behind ? undefined : this.answer; }

  /** The passages on the screen, when they answer the words that are typed now. */
  get answer(): readonly ShownPassage[] | undefined { return this.painted && this.older() === undefined ? this.painted.shown : undefined; }

  /** More passages match than the limit of the question lets on the screen. */
  get more(): boolean { return this.answer !== undefined && Boolean(this.painted!.base.beyondLimit?.length); }

  /** What another wording finds now. It draws nothing. */
  async answerTo(other: Asked, signal: AbortSignal): Promise<ShownPassage[]> { return (await this.answers.to(other, signal)).shown; }

  /** Every choice asked for until now is in the draft when this ends. */
  async chosen(): Promise<void> { await this.turn; await this.writing; }

  onunload(): void {
    this.state.stop();
    this.run?.abort();
    this.closing.abort();
    window.clearTimeout(this.following);
    this.plugin.checks.revision++;
    this.plugin.views.delete(this);
    if (this.autoKey && this.plugin.autoViews.get(this.autoKey) === this) this.plugin.autoViews.delete(this.autoKey);
    this.containerEl.empty();
  }

  refresh(): Promise<void> { this.behind = true; this.draft?.outdated(); return this.draft?.asleep ? Promise.resolve() : this.find(); }

  private async find(): Promise<void> {
    const token = this.state.begin();
    if (!token) return;
    this.run?.abort();
    const run = this.run = new AbortController();
    const current = () => token.current() && !this.plugin.stopped;
    let spec: QuerySpec | undefined;
    try {
      const { draft } = this, from = draft?.from, note = draft ? undefined : this.queryFile(), file = draft ?? note!, text = note ? await this.plugin.app.vault.cachedRead(note) : draft!.text, block = draft ? draft.block : this.blockSource;
      if (!current()) return;
      if (draft && block === undefined) { this.question = undefined; this.closePanel(); draft.waiting(null); draft.drawn(); return; }
      // A note with explicit query blocks does not also get an automatic view.
      if (block === undefined && QUERY_FENCE.test(text)) { this.closePanel(); return; }
      this.inNote ||= block !== undefined && holdsBlock(text, block);
      spec = parseQuery(file.path, text, this.plugin.settings.queryFolder, block);
      // Links resolve only once the vault is listed, so this waits for the index too.
      if (!this.panel) this.openPanel();
      await this.plugin.index.whenReady();
      if (!current()) return;
      spec.contextPaths = [...resolveContext(this.plugin.app, file, spec.contextPaths)];
      // The answer to this question stays up, and usable, until a newer one is complete.
      this.where = spec.scope && this.plugin.scopes.words(spec.scope);
      if (this.wide) spec.scope = undefined;
      const before = this.question, asked = this.question = askedKey(spec);
      // While a person tries words, the passages of the older ones stay, and say so. An empty screen between two letters helps nobody.
      if (!draft && this.current && questionKey(this.current.spec) !== questionKey(spec)) this.closePanel();
      const panel = this.openPanel();
      if (!this.current || before !== asked) this.progress("Finding passages locally…");
      panel.older(this.older());
      const result = await this.answers.search(spec, readChoices(text, spec), draft ? { path: file.path, text, from } : file.path, run.signal);
      if (!current()) return;
      await this.settle(result, spec, current);
      if (!current()) return;
      this.panel?.stale(null);
    } catch (error) {
      if (!current()) return;
      await this.fail(error, spec, current);
    }
  }

  /** The question that the note asks here now, whatever is on screen. A check looks at this before it sends. */
  async asked(): Promise<Asking | undefined> {
    if (this.draft) try { if (this.draft.block === undefined || this.closing.signal.aborted) return undefined; const { spec, asker } = this.answers.read(this.draft); return { question: askedKey(spec), asker }; } catch { return undefined; }
    try {
      const file = this.queryFile(), texts = await this.plugin.texts.read(file);
      if (this.closing.signal.aborted) return undefined;
      const asked = new Set(texts.map(text => {
        if (this.blockSource === undefined ? QUERY_FENCE.test(text) : this.inNote && !holdsBlock(text, this.blockSource)) return undefined;
        const spec = parseQuery(file.path, text, this.plugin.settings.queryFolder, this.blockSource);
        return askedKey({ ...spec, scope: this.wide ? undefined : spec.scope, contextPaths: [...resolveContext(this.plugin.app, file, spec.contextPaths)] });
      }));
      // An editor and the saved note that disagree ask nothing yet.
      const [question] = asked;
      return asked.size === 1 && question !== undefined ? { question, asker: file.path } : undefined;
    } catch { return undefined; }
  }

  /** Jev judged passages of this question, asked here or in another place. */
  answered(question: string): void { if (this.question && sameQuestion(this.question, question)) this.checkChanged(); else this.draft?.scored(question); }

  /** A check of this question started, went on or ended. */
  checkChanged(): void {
    const sending = this.sending();
    this.panel?.sending(sending, this.place());
    if (this.toldOf && this.toldOf === sending.report && this.toldOf.over) {
      this.panel?.announce(this.toldOf.reason ? `${this.toldOf.reason} Nothing more is sent.` : `The check is done. Jev judged ${count(this.toldOf.answered)}.${this.toldOf.kept + this.toldOf.held ? ` ${count(this.toldOf.kept + this.toldOf.held)} did not go, because a note became private.` : ""}`);
      this.toldOf = undefined;
    }
    // The first look comes at once, so that no pane goes on offering what is being sent.
    this.following ??= window.setTimeout(() => {
      this.following = undefined;
      void this.inTurn(async () => {
        const { current } = this;
        if (!current?.base.update) return;
        const base = current.base.update();
        this.current = { ...current, base, ...await this.answers.compose(base, current.spec, current.choices) };
        await this.draw();
      }).catch(error => console.warn("Qualitative Query: answers could not be shown", error));
    }, FOLLOW_MS);
  }

  private sending(): Sending {
    const { plugin: { checks } } = this, question = this.shownQuestion;
    return question === undefined ? { underWay: 0 } : { report: checks.report(question), underWay: checks.underWayFor(question) };
  }

  /** In a tried question, that of the answer on the screen: the typed words can be ahead of it. */
  private get shownQuestion(): string | undefined { return this.draft && this.current ? askedKey(this.current.spec) : this.question; }

  private place(): Place | undefined {
    const { plugin: { checks, scopes } } = this, question = this.shownQuestion, scope = this.draft && this.current?.spec.scope, where = this.draft ? scope && scopes.words(scope) : this.where;
    return where === undefined ? undefined : { words: where, wide: this.wide, ...(this.draft ? { fixed: true } : {}), ...(question !== undefined && checks.running(question) ? { busy: "Not while Jev checks. Wait, or select Stop." } : {}) };
  }

  /** Until the new answer is there, the offer on screen is that of another place, and `check` refuses it. */
  private look(wide: boolean): void {
    if (wide === this.wide || (this.question !== undefined && this.plugin.checks.running(this.question))) return;
    this.wide = wide; this.question = undefined;
    this.plugin.checks.revision++;
    this.invalidate();
    void this.refresh().then(() => { const scope = this.current?.base.scope; if (this.wide === wide) this.panel?.announce(scope ? `Looks in ${scope.notes.size} of ${scope.of} notes.` : "Looks in the whole vault."); });
  }

  private queryFile(): TFile {
    const file = this.plugin.app.vault.getAbstractFileByPath(this.path);
    if (!(file instanceof TFile)) throw new Error("The query note no longer exists. Open its new location or close this view.");
    return this.note = file;
  }

  private openPanel(): ResultPanel {
    if (!this.panel) {
      this.panel = this.addChild(new ResultPanel(this.plugin.app, this.containerEl, this.answers.expand, this.actions, this.draft && this.older));
      if (this.draft) this.panel.progress(null);
    }
    return this.panel;
  }

  private progress(text: string | null): void { if (this.draft) { this.draft.waiting(text); this.panel?.progress(null); } else this.panel?.progress(text); }

  /** The passages that no other try finds. */
  onlyHere(ids: ReadonlySet<string> | undefined): void { this.panel?.onlyHere(ids); }

  private closePanel(): void {
    if (this.panel) this.removeChild(this.panel);
    this.panel = undefined; this.current = this.painted = undefined; this.broken = false; this.retry = undefined; this.statusFor = undefined;
    this.containerEl.empty();
    this.containerEl.removeClass("qq-view");
  }

  /** The answer beside what the reader read of it before. An answer that is only an error is none. */
  private async reading(current: Current): Promise<Reading | undefined> {
    const { base, spec, review, shown } = current, { index, marks, app } = this.plugin;
    if (base.status === "error" || !base.corpus) return undefined;
    const seen = shown.flatMap(({ judgement, covers }) => [judgement, ...covers]).map(({ candidate }) => candidate);
    const out = new Set([...seen.map(({ id }) => id), ...review.removed.flatMap(({ judgement }) => judgement ? [judgement.candidate.id] : [])]);
    const rest = [...review.result.judgements, ...base.beyondLimit ?? [], ...base.belowThreshold ?? []].map(({ candidate }) => candidate).filter(({ id }) => !out.has(id));
    const answer: AnswerNow = { shown: seen, rest, corpus: base.corpus, notes: app.vault.getMarkdownFiles().map(({ path }) => path), unread: index.unreadable, skipped: index.skipped };
    const question = questionKey(spec), stats = base.stats;
    const about = { answer, question, passages: shown.map(({ block }) => `${block.headingPath.join("\n")}\n${displayText(block)}`), nearby: shown.some(({ judgement, block }) => block !== judgement.candidate), only: stats?.truncated ? stats.windowLimit : undefined };
    // To try words leaves nothing behind, so an answer that was not marked before is not marked here.
    if (this.draft) { const known = await marks.news(question, () => answer).catch(() => undefined); return known && { ...about, news: known, undo: false, fixed: true }; }
    if (this.late) return { ...about, undo: false, waiting: true };
    const asked = marks.news(question, () => answer);
    let timer: number | undefined;
    try {
      const news = await Promise.race([asked, new Promise<"late">(resolve => { timer = window.setTimeout(() => resolve("late"), LATE_MS); })]);
      if (news !== "late") return { ...about, news, undo: marks.canUndo(question) };
      // The passages do not wait for the storage of the marks. When it answers, or fails, the question is drawn again.
      this.late = true;
      const done = () => { this.late = false; if (!this.closing.signal.aborted) this.readChanged(); };
      void asked.then(done, done);
      return { ...about, undo: false, waiting: true };
    } catch (error) { return { ...about, undo: false, fault: error instanceof Error ? error.message : String(error) }; }
    finally { window.clearTimeout(timer); }
  }

  /** The reader marked a question, here or in another view. Nothing else changed, so nothing is searched again. */
  readChanged(question?: string): void {
    if (question === undefined || (this.current && questionKey(this.current.spec) === question)) void this.inTurn(() => this.draw()).catch(error => console.warn("Qualitative Query: the marks could not be shown", error));
  }
  private changeRead(work: (question: string) => Promise<boolean>, said: string): void {
    const { current } = this;
    if (!current || this.marking) return;
    const question = questionKey(current.spec);
    this.marking = true;
    void work(question).then(did => { for (const view of this.plugin.views) view.readChanged(question); if (did) this.panel?.announce(said); },
      (error: unknown) => this.panel?.tellNews(`This device did not keep the change. ${error instanceof Error ? error.message : String(error)}`)).finally(() => { this.marking = false; });
  }

  /** One at a time, in the order asked. A failure ends its own turn and no other. */
  private inTurn(work: () => Promise<void>): Promise<void> {
    const result = this.turn.then(work);
    this.turn = result.catch(() => undefined);
    return result;
  }

  /** Put a finished run on screen, under the choices in the note and any not written yet. */
  private settle(base: QueryResult, spec: QuerySpec, wanted: () => boolean): Promise<void> {
    return this.inTurn(async () => {
      // Taken before the read: an edit written while reading is in one of the two, or harmlessly in both.
      const before = [...this.unsaved], key = questionKey(spec);
      const stored = readChoices(this.draft ? this.draft.text : await this.plugin.app.vault.read(this.queryFile()), spec);
      const edits = [...before, ...this.unsaved.filter(edit => !before.includes(edit))].filter(edit => questionKey(edit.spec) === key);
      const choices = edits.reduce((choices, { edit }) => editChoices(choices, edit), stored);
      const next = { base, spec, choices, ...await this.answers.compose(base, spec, choices) };
      if (!wanted()) return;
      this.broken = this.behind = false;
      this.current = { ...next, undo: this.current && questionKey(this.current.spec) === key ? this.current.undo : undefined };
      await this.draw();
    });
  }

  private async draw(touched?: string): Promise<void> {
    const { panel, current } = this;
    if (!panel || !current) return;
    const { spec, review, shown } = current;
    this.dropOldStatus(panel, current);
    const passage = current.undo && review.removed.find(({ state, judgement }) => state === "active" && judgement && refKey(review.refs.get(judgement.candidate.id)!) === current.undo!.key);
    const reading = await this.reading(current);
    await panel.show({ spec, review, shown, settled: true, sending: this.sending(), place: this.place(), reading, unreadable: this.plugin.index.unreadable, saved: this.draft ? [] : this.plugin.savedFrom(this.path), undo: passage && { passage, ...current.undo! } }, touched);
    this.painted = current;
    if (this.older() === undefined) this.progress(null);
    this.draft?.drawn();
  }

  /** "Saved" and "Retry save" speak of the passages they were said about. */
  private dropOldStatus(panel: ResultPanel, current: Current): void {
    if (this.saving || this.statusFor === undefined || this.statusFor === this.passages(current)) return;
    this.statusFor = undefined; this.retry = undefined;
    panel.saving(false, "");
  }

  /** An update failed. Passages already found for this same question stay, and stay usable, marked as not updated. */
  private async fail(error: unknown, spec: QuerySpec | undefined, wanted = () => true): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    await this.inTurn(async () => {
      if (!wanted()) return;
      if (this.panel && this.current && spec && questionKey(this.current.spec) === questionKey(spec)) {
        // A run that began to answer may have replaced what is still the last complete answer.
        await this.draw();
        this.panel.stale(message);
        this.progress(null);
        this.panel.announce(`Not updated. ${message}`);
        return;
      }
      this.closePanel();
      const asked = spec ?? { question: "", folder: this.plugin.settings.queryFolder, contextPaths: [], criteria: { mode: "generic" as const } };
      const { review, shown } = await this.answers.compose({ status: "error", candidates: [], judgements: [], error: message }, asked, { included: [], removed: [], order: [] });
      const panel = this.openPanel();
      await panel.show({ spec: asked, review, shown, settled: false, sending: this.sending(), unreadable: this.plugin.index.unreadable });
      this.broken = true;
      this.progress(null);
      this.draft?.drawn();
    });
  }

  /** Another view of this note changed its choices. The run on screen is still the right one. */
  async choicesChanged(): Promise<void> {
    const { current } = this;
    if (!current) return;
    try { await this.settle(current.base, current.spec, () => this.current?.base === current.base); }
    catch (error) { await this.fail(error, current.spec); }
  }

  /** `touched` is the passage acted on, if it is one on screen. */
  private act(touched: string, decide: Decide, say: (before: Current, after: Current) => string): void {
    if (this.older() !== undefined) return;
    const pressed = this.painted && questionKey(this.painted.spec);
    void this.inTurn(async () => {
      // The words can be others by now, and the choice was not about those.
      const before = this.current && questionKey(this.current.spec) === pressed ? this.current : undefined;
      const edit = before && await decide(before);
      if (!before || !edit) return;
      const { base, spec } = before;
      // Refuse now, with the reason, what the note could not take later.
      updateChoices(this.draft ? this.draft.text : await this.plugin.app.vault.cachedRead(this.queryFile()), spec, [edit]);
      this.unsaved.push({ spec, edit });
      void (this.writing ??= this.write());
      const choices = editChoices(before.choices, edit);
      const after: Current = this.current = { base, spec, choices, ...await this.answers.compose(base, spec, choices) };
      if (edit.kind === "remove") {
        const at = position(before.review, before.shown, touched);
        after.undo = { key: touched, after: at > 0 ? refKey(before.review.refs.get(before.shown[at - 1].judgement.candidate.id)!) : undefined };
      }
      await this.draw(touched);
      this.panel?.announce(say(before, after));
    }).catch(error => { new Notice(error instanceof Error ? error.message : String(error)); });
  }

  /** Write what is waiting, together, until nothing is. Continues after the view closes. */
  private async write(): Promise<void> {
    try {
      while (this.unsaved.length) {
        const batch = [...this.unsaved];
        let failure: unknown;
        const update = (text: string) => batch.reduce((text, { spec, edit }) => updateChoices(text, spec, [edit]), text);
        try { await (this.draft ? this.draft.write(update) : this.plugin.writeChoices(this.queryFile(), update, this)); }
        catch (error) { failure = error ?? new Error("The query note could not be written."); }
        this.unsaved = this.unsaved.filter(edit => !batch.includes(edit));
        if (failure === undefined) continue;
        new Notice(`Could not remember your last change to these passages. ${failure instanceof Error ? failure.message : ""}`.trim());
        void this.choicesChanged();
      }
    } finally { this.writing = undefined; }
  }

  /** The one way for text to leave. `offer` is what the panel had on screen when it was pressed. */
  private check(offer: Offer, passages: number): boolean {
    if (offer.question !== this.question || this.older() !== undefined) return false;
    const { checks } = this.plugin, started = checks.start(offer, passages);
    this.toldOf = started ? checks.report(offer.question) : undefined;
    if (!this.toldOf) return started;
    const told = `Jev is checking ${count(this.toldOf.total)}.`;
    this.panel?.announce(told);
    // After the check an edited passage has no mark that would find its place again, so the note takes its present name now.
    if (this.current?.review.order) this.act("", ({ review: { order, superseded } }) => order && { kind: "order", order, superseded }, () => told);
    return started;
  }

  private readonly actions: PanelActions = {
    check: (offer, passages) => this.check(offer, passages),
    stop: () => {
      const { question, plugin: { checks } } = this;
      if (question === undefined) return;
      checks.stop(question);
      const left = checks.underWayFor(question);
      this.panel?.announce(`Stopped. Nothing more is sent.${left ? ` ${count(left)} ${left === 1 ? "is" : "are"} already on the way to Jev.` : ""}`);
    },
    keepPrivate: path => { void this.plugin.keepPrivate(path).then(text => { this.panel?.announce(text); new Notice(text); }); },
    look: wide => this.look(wide),
    markRead: answer => this.changeRead(question => this.plugin.marks.mark(question, answer), `Marked as read: ${count(answer.shown.length)}.`),
    undoRead: () => this.changeRead(question => this.plugin.marks.takeBack(question), "The mark is taken back."),
    readAgain: () => { void this.plugin.readAgain(); },
    remove: key => this.act(key, ({ review, shown }) => {
      const passage = shown[position(review, shown, key)];
      return passage && { kind: "remove", passage: review.refs.get(passage.judgement.candidate.id)! };
    }, (before, after) => {
      const known = new Set(before.shown.map(({ judgement }) => judgement.candidate.id));
      const revealed = after.shown.filter(({ judgement }) => !known.has(judgement.candidate.id)).length;
      return `Removed. ${count(after.shown.length)} left.${revealed ? ` ${count(revealed)} that it covered ${revealed === 1 ? "is" : "are"} now shown.` : ""}`;
    }),
    putBack: ({ refs, judgement }) => this.act(judgement ? this.keyOf(judgement) : "", () => ({ kind: "put-back", passages: refs }), (_before, { shown }) => {
      const at = shown.findIndex(passage => passage.judgement.candidate.id === judgement?.candidate.id);
      return at < 0 ? "Removal forgotten." : `Put back as passage ${at + 1} of ${shown.length}.`;
    }),
    move: (key, by) => this.act(key, ({ review, shown }) => moveEdit(review, shown, position(review, shown, key), by),
      (_before, { review, shown }) => `Now passage ${position(review, shown, key) + 1} of ${shown.length}.`),
    automaticOrder: () => this.act("", () => ({ kind: "automatic-order" }), () => "Passages are in automatic order."),
    include: judgement => this.act("", async ({ review }) => {
      const entry = await inclusionFor(judgement);
      // Including a passage is the later decision, so an earlier removal of the same words must not hide it.
      const clears = review.removed.filter(({ refs, state }) => refs.some(ref => entry.fingerprint.startsWith(ref.fingerprint) && (ref.path === entry.path || state === "lapsed"))).flatMap(({ refs }) => refs);
      return { kind: "include", entry, clears };
    }, (_before, { spec, shown }) => isAgainst(spec.criteria) ? "Noted: you say that it argues against your sentence." : `Included. ${count(shown.length)} in the selection.`),
    undoInclusion: judgement => this.act("", async () => ({ kind: "undo-include", entry: await inclusionFor(judgement) }), (_before, { shown }) => `Inclusion undone. ${count(shown.length)} left.`),
    forgetInclusion: ({ entry }) => this.act("", () => ({ kind: "undo-include", entry }), () => "Inclusion removed."),
    save: () => { void this.save(); },
    compareSaved: saved => this.plugin.openRefresh(saved),
    tryWords: () => this.tryOther(false),
    against: () => { if (this.draft) this.draft.against(); else this.tryOther(true); },
    startEmpty: () => this.draft?.startEmpty(),
    beside: () => { if (this.draft) this.draft.beside(); else void this.chosen().then(() => this.plugin.besideOther(this.path, this.blockSource)).catch((error: unknown) => { new Notice(error instanceof Error ? error.message : String(error)); }); },
    retry: () => { void this.refresh(); },
  };

  private tryOther(against: boolean): void {
    const { current } = this;
    if (current) void this.savedText().then(text => this.plugin.tryWords(current.spec, text, this.path, against)).catch((error: unknown) => { new Notice(error instanceof Error ? error.message : String(error)); });
  }
  /** The note with every choice that was asked for. */
  private async savedText(): Promise<string> { await this.chosen(); return this.plugin.app.vault.read(this.queryFile()); }

  private keyOf(judgement: Judgement): string {
    const ref = this.current?.review.refs.get(judgement.candidate.id);
    return ref ? refKey(ref) : "";
  }

  /** What a save writes. Of a sentence and what is near it, only what somebody called an objection. */
  private toSave({ spec, base, shown }: Current): readonly ShownPassage[] { return isAgainst(spec.criteria) ? findings(shown, base.selection) : shown; }

  private passages(current: Current): string {
    const { review } = current;
    return this.toSave(current).map(({ judgement }) => refKey(review.refs.get(judgement.candidate.id)!)).join("\n");
  }

  private async save(): Promise<void> {
    // Every action asked for before the save is part of it.
    await this.turn;
    const { current, panel } = this;
    if (!current?.shown.length || !panel) return;
    const chosen = this.toSave(current), against = isAgainst(current.spec.criteria), yours = chosen.filter(({ judgement }) => judgement.manuallyIncluded).length, others = chosen.length - yours;
    if (!chosen.length) { panel.saving(false, "Nothing was saved, because nobody said yet that one of these passages argues against your sentence. Select “It argues against” at those that do."); return; }
    if (!this.state.beginSave()) return;
    const passages = this.statusFor = this.passages(current);
    const save = this.retry?.passages === passages ? this.retry.save : () => bakeNote(this.plugin.app,
      { ...current.review.result, judgements: chosen.map(({ judgement }) => judgement) }, current.spec, this.path, {
        about: against ? ["The title is a sentence, and you looked for what argues against it.", yours && `You said that ${yours === 1 ? "one passage does" : `${yours} of these passages do`}.`, others && `Jev, and not you, said it of ${others === 1 ? "one passage" : `${others} passages`}, so read ${others === 1 ? "that one" : "those"} before you rely on ${others === 1 ? "it" : "them"}.`, "Your notes can hold more against it than this."].filter(Boolean).join(" ") : undefined,
        signal: this.closing.signal, wide: this.wide && this.where !== undefined,
        onWait: (pending, ms) => panel.saving(true, `Waiting for ${pending} source links · timeout in ${Math.ceil(ms / 1000)}s.`),
      });
    const typing = watchTyping(this.containerEl);
    this.retry = undefined; this.saving = true;
    panel.saving(true, "");
    let file: TFile;
    try { file = await save(); }
    catch (error) {
      typing.stop();
      if (this.closing.signal.aborted) return;
      if (error instanceof PendingSave) this.retry = { passages, save: error.retry };
      panel.saving(false, error instanceof Error ? error.message : String(error), this.retry ? "Retry save" : undefined);
      return;
    } finally {
      this.saving = false;
      if (this.state.endSave()) void this.refresh();
    }
    const { unjudged = 0, skipped = 0, changed = 0 } = current.base.stats ?? {}, missed = unjudged + skipped - changed;
    panel.saving(false, ["Saved.", against && `${count(chosen.length)} of ${current.shown.length}: those that argue against your sentence.`, missed && `The note says that ${missed} matches were not judged by Jev.`, chosen.some(({ judgement }) => judgement.changed) && "The note marks what changed since Jev read it.", chosen.some(({ judgement }) => judgement.kept) && "The note marks the passages that do not go to Jev."].filter(Boolean).join(" "));
    const typed = typing.typed(), open = () => openInFront(this.plugin.app, file);
    typing.stop();
    // Reading view takes no letters. If the note came to the front under a person who types, theirs would go nowhere.
    if (typed) { offerNote(`Passages saved in ${file.path}. The note did not open, because you were typing. `, () => { void open(); }); return; }
    new Notice("Passages saved. Open a source note’s backlinks to see the connection.");
    await open();
  }
}

/** What decides which passages an answer shows, apart from the notes and the settings. */
const answerKey = (spec: QuerySpec): string => JSON.stringify([askedKey(spec), spec.limit, spec.threshold, spec.adjacent]);
/** Where a passage is shown now, by its lasting name; -1 when it is not. */
const position = (review: Review, shown: readonly ShownPassage[], key: string): number => shown.findIndex(({ judgement }) => refKey(review.refs.get(judgement.candidate.id)!) === key);
const count = (passages: number): string => `${passages} passage${passages === 1 ? "" : "s"}`;
