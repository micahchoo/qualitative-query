import { MarkdownRenderChild, Notice, TFile, type App } from "obsidian";
import { applyChoices, editChoices, inclusionFor, moveEdit, placedIds, questionKey, readChoices, refKey, updateChoices, type ChoiceEdit, type Choices, type Review } from "./manual-selection";
import { bakeNote, PendingSave } from "./bake";
import { parseQuery, QUERY_FENCE, resolveContext } from "./query";
import { ResultPanel, type PanelActions } from "./render";
import { expandBlock } from "./markdown";
import { visibleSelection, type Expansion, type ShownPassage } from "./selection";
import { ViewState } from "./view-state";
import type { QueryEngine } from "./engine";
import type { VaultIndex } from "./indexer";
import type { Settings } from "./settings";
import type { Judgement, QueryResult, QuerySpec } from "./types";

/** What a view reads from the plugin. The plugin is one; a test can be another. */
export interface QueryViewHost {
  app: App;
  settings: Settings;
  index: VaultIndex;
  engine: QueryEngine;
  /** Null when no Jev key is set: the view says so and shows local matches. */
  client: object | null;
  indexError: string;
  clientError: string;
  stopped: boolean;
  views: Set<QueryView>;
  autoViews: Map<string, QueryView>;
  /** Change only the choices kept in a query note. Other views of that note pick them up; no question runs again. */
  writeChoices(file: TFile, update: (text: string) => string, from: QueryView): Promise<void>;
}

/** A finished run with the reader's choices applied: everything the screen and a save read. */
interface Current { base: QueryResult; spec: QuerySpec; choices: Choices; review: Review; shown: ShownPassage[]; undo?: { key: string; after?: string } }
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

  constructor(
    private readonly plugin: QueryViewHost,
    el: HTMLElement,
    private readonly sourcePath: string,
    private readonly blockSource?: string,
    private readonly autoKey?: string,
  ) { super(el); }

  get path(): string { return this.note?.path ?? this.sourcePath; }

  onload(): void {
    this.plugin.views.add(this);
    void this.refresh();
  }

  invalidate(): void { if (this.state.invalidate() === "abort") this.run?.abort(); }

  onunload(): void {
    this.state.stop();
    this.run?.abort();
    this.closing.abort();
    this.plugin.views.delete(this);
    if (this.autoKey && this.plugin.autoViews.get(this.autoKey) === this) this.plugin.autoViews.delete(this.autoKey);
    this.containerEl.empty();
  }

  async refresh(): Promise<void> {
    const token = this.state.begin();
    if (!token) return;
    this.run?.abort();
    const run = this.run = new AbortController();
    const current = () => token.current() && !this.plugin.stopped;
    let spec: QuerySpec | undefined;
    try {
      const file = this.queryFile();
      const text = await this.plugin.app.vault.cachedRead(file);
      if (!current()) return;
      // A note with explicit query blocks does not also get an automatic view.
      if (this.blockSource === undefined && QUERY_FENCE.test(text)) { this.closePanel(); return; }
      spec = parseQuery(file.path, text, this.plugin.settings.queryFolder, this.blockSource);
      spec.contextPaths = [...resolveContext(this.plugin.app, file, spec.contextPaths)];
      // The answer to this question stays up, and usable, until a newer one is complete.
      if (this.current && questionKey(this.current.spec) !== questionKey(spec)) this.closePanel();
      this.openPanel();
      await this.plugin.index.whenReady();
      if (!current()) return;
      if (this.plugin.indexError) throw new Error(this.plugin.indexError);
      if (this.plugin.clientError) throw new Error(this.plugin.clientError);
      const placed = await placedIds(readChoices(text, spec), path => this.plugin.index.blocksForPath(path));
      const result = await this.ask(spec, run.signal, current, placed);
      if (!current()) return;
      await this.settle(result, spec, file, current);
      if (current()) this.panel?.stale(null);
    } catch (error) {
      if (!current()) return;
      await this.fail(error, spec);
    }
  }

  private async ask(spec: QuerySpec, signal: AbortSignal, current: () => boolean, placed: ReadonlySet<string>): Promise<QueryResult> {
    const { settings, engine, client } = this.plugin, started = Date.now(), first = !this.current;
    let completed = 0, total = 0, partial = 0, rendering = Promise.resolve();
    const showProgress = () => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      if (!current() || (!first && !seconds)) return;
      this.panel?.progress(client ? `Jev is checking passages: ${completed}/${total} · ${seconds}s` : "Finding passages locally…");
    };
    const timer = window.setInterval(showProgress, 1000);
    try {
      return await engine.run(spec, settings.candidateLimit, settings.resultLimit, spec.threshold ?? settings.threshold,
        (done, count) => { completed = done; total = count; showProgress(); },
        first ? result => {
          const revision = ++partial;
          rendering = rendering.then(async () => {
            if (!current() || revision !== partial) return;
            const choices = readChoices(await this.plugin.app.vault.cachedRead(this.queryFile()), spec);
            const { review, shown } = await this.compose(result, spec, choices);
            if (current() && revision === partial) await this.panel?.show({ spec, review, shown, settled: false });
          }).catch(error => console.warn("Qualitative Query: partial rendering failed", error));
        } : undefined, signal, placed);
    } finally {
      window.clearInterval(timer);
      partial++;
      await rendering;
    }
  }

  private queryFile(): TFile {
    const file = this.plugin.app.vault.getAbstractFileByPath(this.path);
    if (!(file instanceof TFile)) throw new Error("The query note no longer exists. Open its new location or close this view.");
    return this.note = file;
  }

  private openPanel(): ResultPanel {
    if (!this.panel) this.panel = this.addChild(new ResultPanel(this.plugin.app, this.containerEl, this.expand, this.actions));
    return this.panel;
  }

  private closePanel(): void {
    if (this.panel) this.removeChild(this.panel);
    this.panel = undefined; this.current = undefined; this.retry = undefined; this.statusFor = undefined;
    this.containerEl.empty();
    this.containerEl.removeClass("qq-view");
  }

  private readonly expand: Expansion = (candidate, adjacent) => expandBlock(candidate, this.plugin.index.blocksForPath(candidate.path), adjacent);

  /** What is saved is what is shown: one Selection, read by the panel and the save alike. */
  private async compose(base: QueryResult, spec: QuerySpec, choices: Choices): Promise<Pick<Current, "review" | "shown">> {
    const review = await applyChoices(choices, base, path => this.plugin.index.blocksForPath(path));
    return { review, shown: visibleSelection(review.result.judgements, spec.adjacent ?? 0, this.expand) };
  }

  /** One at a time, in the order asked. A failure ends its own turn and no other. */
  private inTurn(work: () => Promise<void>): Promise<void> {
    const result = this.turn.then(work);
    this.turn = result.catch(() => undefined);
    return result;
  }

  /** Put a finished run on screen, under the choices in the note and any not written yet. */
  private settle(base: QueryResult, spec: QuerySpec, file: TFile, wanted: () => boolean): Promise<void> {
    return this.inTurn(async () => {
      // Taken before the read: an edit written while reading is in one of the two, or harmlessly in both.
      const before = [...this.unsaved], key = questionKey(spec);
      const stored = readChoices(await this.plugin.app.vault.read(file), spec);
      const edits = [...before, ...this.unsaved.filter(edit => !before.includes(edit))].filter(edit => questionKey(edit.spec) === key);
      const choices = edits.reduce((choices, { edit }) => editChoices(choices, edit), stored);
      const next = { base, spec, choices, ...await this.compose(base, spec, choices) };
      if (!wanted()) return;
      this.current = { ...next, undo: this.current?.undo };
      await this.draw();
    });
  }

  private async draw(touched?: string): Promise<void> {
    const { panel, current } = this;
    if (!panel || !current) return;
    const { spec, review, shown } = current;
    this.dropOldStatus(panel, current);
    const passage = current.undo && review.removed.find(({ state, judgement }) => state === "active" && judgement && refKey(review.refs.get(judgement.candidate.id)!) === current.undo!.key);
    await panel.show({ spec, review, shown, settled: true, undo: passage && { passage, ...current.undo! } }, touched);
    panel.progress(null);
  }

  /** "Saved" and "Retry save" speak of the passages they were said about. */
  private dropOldStatus(panel: ResultPanel, current: Current): void {
    if (this.saving || this.statusFor === undefined || this.statusFor === this.passages(current)) return;
    this.statusFor = undefined; this.retry = undefined;
    panel.saving(false, "");
  }

  /** An update failed. Passages already found for this same question stay, and stay usable, marked as not updated. */
  private async fail(error: unknown, spec: QuerySpec | undefined): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    await this.inTurn(async () => {
      if (this.panel && this.current && spec && questionKey(this.current.spec) === questionKey(spec)) {
        this.panel.stale(message);
        this.panel.progress(null);
        this.panel.announce(`Not updated. ${message}`);
        return;
      }
      this.closePanel();
      const asked = spec ?? { question: "", folder: this.plugin.settings.queryFolder, contextPaths: [], criteria: { mode: "generic" as const } };
      const { review, shown } = await this.compose({ status: "error", candidates: [], judgements: [], error: message }, asked, { included: [], removed: [], order: [] });
      const panel = this.openPanel();
      await panel.show({ spec: asked, review, shown, settled: false });
      panel.progress(null);
    });
  }

  /** Another view of this note changed its choices. The run on screen is still the right one. */
  async choicesChanged(): Promise<void> {
    const { current } = this;
    if (!current) return;
    try { await this.settle(current.base, current.spec, this.queryFile(), () => this.current?.base === current.base); }
    catch (error) { await this.fail(error, current.spec); }
  }

  /** `touched` is the passage acted on, if it is one on screen. */
  private act(touched: string, decide: Decide, say: (before: Current, after: Current) => string): void {
    void this.inTurn(async () => {
      const before = this.current;
      const edit = before && await decide(before);
      if (!before || !edit) return;
      const { base, spec } = before;
      // Refuse now, with the reason, what the note could not take later.
      updateChoices(await this.plugin.app.vault.cachedRead(this.queryFile()), spec, [edit]);
      this.unsaved.push({ spec, edit });
      void (this.writing ??= this.write());
      const choices = editChoices(before.choices, edit);
      const after: Current = this.current = { base, spec, choices, ...await this.compose(base, spec, choices) };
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
        try { await this.plugin.writeChoices(this.queryFile(), text => batch.reduce((text, { spec, edit }) => updateChoices(text, spec, [edit]), text), this); }
        catch (error) { failure = error ?? new Error("The query note could not be written."); }
        this.unsaved = this.unsaved.filter(edit => !batch.includes(edit));
        if (failure === undefined) continue;
        new Notice(`Could not remember your last change to these passages. ${failure instanceof Error ? failure.message : ""}`.trim());
        void this.choicesChanged();
      }
    } finally { this.writing = undefined; }
  }

  private readonly actions: PanelActions = {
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
    }, (_before, { shown }) => `Included. ${count(shown.length)} in the selection.`),
    undoInclusion: judgement => this.act("", async () => ({ kind: "undo-include", entry: await inclusionFor(judgement) }), (_before, { shown }) => `Inclusion undone. ${count(shown.length)} left.`),
    forgetInclusion: ({ entry }) => this.act("", () => ({ kind: "undo-include", entry }), () => "Inclusion removed."),
    save: () => { void this.save(); },
    retry: () => { void this.refresh(); },
  };

  private keyOf(judgement: Judgement): string {
    const ref = this.current?.review.refs.get(judgement.candidate.id);
    return ref ? refKey(ref) : "";
  }

  private passages({ review, shown }: Current): string {
    return shown.map(({ judgement }) => refKey(review.refs.get(judgement.candidate.id)!)).join("\n");
  }

  private async save(): Promise<void> {
    // Every action asked for before the save is part of it.
    await this.turn;
    const { current, panel } = this;
    if (!current?.shown.length || !panel || !this.state.beginSave()) return;
    const passages = this.statusFor = this.passages(current);
    const save = this.retry?.passages === passages ? this.retry.save : () => bakeNote(this.plugin.app,
      { ...current.review.result, judgements: current.shown.map(({ judgement }) => judgement) }, current.spec, this.path, {
        signal: this.closing.signal,
        onWait: (pending, ms) => panel.saving(true, `Waiting for ${pending} source links · timeout in ${Math.ceil(ms / 1000)}s.`),
      });
    this.retry = undefined; this.saving = true;
    panel.saving(true, "");
    let file: TFile;
    try { file = await save(); }
    catch (error) {
      if (this.closing.signal.aborted) return;
      if (error instanceof PendingSave) this.retry = { passages, save: error.retry };
      panel.saving(false, error instanceof Error ? error.message : String(error), this.retry ? "Retry save" : undefined);
      return;
    } finally {
      this.saving = false;
      if (this.state.endSave()) void this.refresh();
    }
    panel.saving(false, "Saved.");
    new Notice("Passages saved. Open a source note’s backlinks to see the connection.");
    await this.plugin.app.workspace.getLeaf(true).openFile(file, { state: { mode: "preview" } });
  }
}

/** Where a passage is shown now, by its lasting name; -1 when it is not. */
const position = (review: Review, shown: readonly ShownPassage[], key: string): number => shown.findIndex(({ judgement }) => refKey(review.refs.get(judgement.candidate.id)!) === key);
const count = (passages: number): string => `${passages} passage${passages === 1 ? "" : "s"}`;
