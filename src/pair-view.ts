import { ItemView, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { bakeShared, PendingSave } from "./bake";
import { Arrivals, onePress } from "./one-press";
import { offerNote, openInFront, watchTyping } from "./open-note";
import { choose, NAMES, putBeside, type Pair, type PairHost, type PairRow, type Which } from "./pair";
import { openFolds, showWords } from "./passage-words";
import { QuestionPicker } from "./question-picker";
import { Questions, readRef, type Question, type QuestionRef, type QuestionsHost } from "./questions";
import type { PassageRef } from "./manual-selection";
import type { QuerySpec } from "./types";
import { ListedNotes } from "./went-private";

export const PAIR_VIEW = "qualitative-query-pair";

export interface PairViewHost extends PairHost, QuestionsHost {
  index: PairHost["index"];
  /** The open tabs of this kind. They are told when a note, a choice or a score changed. */
  pairs: Set<PairView>;
  writeChoices(file: TFile, update: (text: string) => string): Promise<void>;
  /** Bring the tab with these tried words to the front. */
  showTry(key: string): void;
}
interface Undo { which: Which; ref: PassageRef; spec: QuerySpec }

/** So long after the last change the two questions are asked again. */
const PAUSE_MS = 500;
let ids = 0;
const count = (of: number, more = "passages"): string => `${of} ${of === 1 ? "passage" : more}`;
const said = (error: unknown): string => error instanceof Error ? error.message : String(error);

/**
 * A tab with two questions beside each other.
 *
 * The list stands still while a person reads it. When notes or questions change, both are asked again unseen, and only
 * a real difference is told. The new list comes on a press, or when the tab was out of sight. One thing does not wait:
 * the words of a note that became private go at once.
 */
export class PairView extends ItemView {
  private refs: [QuestionRef | undefined, QuestionRef | undefined] = [undefined, undefined];
  private readonly questions: Questions;
  private pair?: Pair;
  /** What the two say now, when that is not what stands on the screen. */
  private newer?: Pair;
  private listed!: ListedNotes;
  private undo?: Undo;
  private running?: AbortController;
  private readonly closing = new AbortController();
  private timer?: number;
  private busy = false;
  private asleep = false;
  /** Something changed since the last look. */
  private behind = false;
  private heads!: [HTMLElement, HTMLElement];
  private picks!: [HTMLButtonElement, HTMLButtonElement];
  /** The words of the questions, in those buttons. */
  private words!: [HTMLElement, HTMLElement];
  private opens!: [HTMLButtonElement, HTMLButtonElement];
  private lookButton!: HTMLButtonElement;
  private saveButton!: HTMLButtonElement;
  private status!: HTMLElement;
  private undoButton!: HTMLButtonElement;
  private list!: HTMLElement;
  private moves!: Arrivals;

  constructor(leaf: WorkspaceLeaf, private readonly host: PairViewHost) { super(leaf); this.questions = new Questions(host); }

  getViewType(): string { return PAIR_VIEW; }
  getDisplayText(): string { return "Two questions"; }
  getIcon(): string { return "columns-2"; }

  /** Which questions, and none of their words. */
  getState(): Record<string, unknown> { return { ...super.getState(), first: this.refs[0], second: this.refs[1] }; }
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { first, second } = (state ?? {}) as Record<string, unknown>, refs = [readRef(first), readRef(second)] as PairView["refs"];
    if (refs[0] || refs[1]) { this.refs = refs; void this.look(); }
    await super.setState(state, result);
  }

  onOpen(): Promise<void> {
    const { contentEl: el, host, app } = this;
    host.pairs.add(this);
    el.empty();
    el.addClass("qq-pair");
    const top = el.createDiv({ cls: "qq-pair-top" }), button = (parent: HTMLElement, action: string, text: string, press: () => void) => {
      const made = parent.createEl("button", { text, attr: { type: "button", "data-qq-action": action } });
      this.registerDomEvent(made, "click", () => { if (made.getAttribute("aria-disabled") !== "true") press(); });
      return made;
    };
    const sides = ([0, 1] as const).map(which => {
      const side = top.createDiv({ cls: "qq-pair-side" }), name = side.createSpan({ cls: "qq-status", text: which ? "Second" : "First", attr: { id: `qq-pair-${++ids}` } });
      const pick = button(side, `pick-${NAMES[which]}`, "", () => { void this.pick(which); }), words = pick.createSpan({ text: "Choose a question" }), open = button(side, `open-${NAMES[which]}`, "Open", () => this.openQuestion(which));
      pick.addClass("qq-pair-pick"); pick.id = `qq-pair-${++ids}`; open.id = `qq-pair-${++ids}`;
      pick.setAttribute("aria-labelledby", `${name.id} ${pick.id}`); open.setAttribute("aria-labelledby", `${open.id} ${name.id}`);
      return { pick, words, open, head: side.createDiv({ cls: "qq-status qq-pair-about" }) };
    });
    this.picks = [sides[0].pick, sides[1].pick]; this.words = [sides[0].words, sides[1].words]; this.opens = [sides[0].open, sides[1].open]; this.heads = [sides[0].head, sides[1].head];
    const row = top.createDiv({ cls: "qq-send-actions" });
    this.saveButton = button(row, "save-shared", "Save what both show", () => { void this.saveShared(); });
    // It stays in sight while the lists scroll: a step far down says here what it did, and goes back from here.
    const now = el.createDiv({ cls: "qq-pair-now" });
    this.status = now.createEl("p", { cls: "qq-status qq-pair-status", attr: { role: "status" } });
    this.undoButton = button(now, "put-back", "Put it back", () => { void this.putBack(); });
    this.lookButton = button(now, "look-again", "Look again", () => { void this.lookAgain(); });
    this.list = el.createDiv({ cls: "qq-pair-list" });
    this.moves = new Arrivals(el, this.list);
    this.register(onePress(top));
    this.register(onePress(now));
    this.register(onePress(this.list, { untimely: (_event, control) => this.moves.justCame(control) }));
    this.listed = new ListedNotes(app, host.privacy, host.texts, () => this.hide());
    this.register(() => this.listed.stop());
    this.registerEvent(app.vault.on("rename", (file, from) => { this.refs = this.refs.map(ref => ref && "path" in ref && ref.path === from ? { ...ref, path: file.path } : ref) as PairView["refs"]; this.keepLayout(); this.outdated(); }));
    this.sleepWhenHidden();
    this.describe();
    return Promise.resolve();
  }
  onClose(): Promise<void> {
    this.host.pairs.delete(this);
    this.closing.abort(); this.running?.abort(); window.clearTimeout(this.timer);
    return Promise.resolve();
  }
  private keepLayout(): void { void this.app.workspace.requestSaveLayout(); }

  /** Nobody looks at a tab behind another one, so there the list may change by itself, and it does so when it comes back. */
  private sleepWhenHidden(): void {
    if (typeof ResizeObserver !== "function") return;
    const { contentEl: el } = this, size = new ResizeObserver(() => {
      const was = this.asleep;
      this.asleep = el.clientWidth === 0 || el.clientHeight === 0;
      if (this.asleep) window.clearTimeout(this.timer);
      if (was && !this.asleep && this.behind) void this.look();
    });
    size.observe(el);
    this.register(() => size.disconnect());
  }

  /** Put this question on one side. The other side stays. */
  async take(which: Which, question: Question): Promise<void> {
    this.refs[which] = await this.questions.refOf(question);
    this.undo = undefined;
    this.keepLayout();
    await this.look();
  }
  /** Let the person choose a question for a side. */
  async pick(which: Which): Promise<void> {
    if (this.busy) return;
    const other = this.refs[1 - which], all = await this.questions.all(), refs = await Promise.all(all.map(question => this.questions.refOf(question)));
    if (this.closing.signal.aborted) return;
    new QuestionPicker(this.app, all.filter((_question, i) => JSON.stringify(refs[i]) !== JSON.stringify(other)), NAMES[which], question => { void this.take(which, question); }).open();
  }
  private openQuestion(which: Which): void {
    const ref = this.refs[which];
    if (!ref) return;
    if ("tried" in ref) { void this.questions.find(ref).then(({ tried }) => this.host.showTry(tried!.key), (error: unknown) => this.say(said(error))); return; }
    this.openNote(ref.path);
  }
  private openNote(path: string, line?: number): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) { this.say(`${path} is not there now.`); return; }
    void this.app.workspace.getLeaf("tab").openFile(file, line === undefined ? { state: { mode: "preview" } } : { eState: { line } });
  }

  private async ask(signal: AbortSignal): Promise<Pair> {
    const [first, second] = this.refs;
    if (!first || !second) throw new Error("Choose two questions.");
    const questions = [await this.questions.find(first), await this.questions.find(second)] as const;
    // Tried words change while the tab stays the same one. After a restart they must still be known.
    const refs = await Promise.all(questions.map(question => this.questions.refOf(question)));
    signal.throwIfAborted();
    if (JSON.stringify(refs) !== JSON.stringify(this.refs)) { this.refs = [refs[0], refs[1]]; this.keepLayout(); }
    return putBeside(this.host, questions, signal);
  }

  /** One thing at a time. It says how it ended when the next one can be pressed. What fails says so, and the list stays. */
  private async work(doing: string, then: (signal: AbortSignal) => Promise<string | undefined>): Promise<void> {
    if (this.busy) return;
    this.running?.abort(); window.clearTimeout(this.timer);
    this.busy = true; this.say(doing); this.describe();
    const end = await then(this.closing.signal).catch(said);
    this.busy = false;
    if (this.closing.signal.aborted) return;
    this.describe(); this.say(end ?? "");
    if (this.behind) this.outdated();
  }
  /** Ask both, and show what they say. */
  private async look(): Promise<void> {
    if (!(this.list as HTMLElement | undefined)) return;
    if (this.busy) { this.behind = true; return; }
    if (!this.refs[0] || !this.refs[1]) { this.pair = this.newer = undefined; await this.nameChosen(); return; }
    await this.work("Asking both questions…", async signal => { this.behind = false; const pair = await this.ask(signal); await this.show(pair, signal); return this.summary(pair); });
  }
  private async lookAgain(): Promise<void> {
    const { newer } = this;
    if (newer && !this.behind) await this.work("Looking again…", async signal => { await this.show(newer, signal); return this.summary(newer); }); else await this.look();
  }

  /** A note, a choice, a score or a tried word changed. */
  outdated(): void {
    if (this.closing.signal.aborted || !this.refs[0] || !this.refs[1]) return;
    this.behind = true;
    this.running?.abort(); window.clearTimeout(this.timer);
    if (this.asleep || this.busy) return;
    this.timer = window.setTimeout(() => { void this.compare(); }, PAUSE_MS);
  }
  /** Ask both without a word, and tell only a real difference. */
  private async compare(): Promise<void> {
    const run = this.running = new AbortController();
    try {
      const now = await this.ask(run.signal);
      if (run.signal.aborted || this.closing.signal.aborted) return;
      this.behind = false;
      if (!this.pair) { await this.show(now, run.signal); this.say(this.summary(now)); return; }
      // The same list, and a note in it was away or private for a moment. Its words can stand there again.
      if (now.sign === this.pair.sign && this.pair.rows.some(({ secret }, i) => secret !== now.rows[i].secret)) await this.show(now, run.signal);
      if (now.sign === this.pair.sign) { if (this.newer) { this.newer = undefined; this.say(this.summary(this.pair)); } return; }
      this.newer = now;
      this.say("Your notes or the questions changed. This list is from before. Select Look again.");
    } catch (error) {
      if (!run.signal.aborted && !this.closing.signal.aborted) this.say(`${said(error)}${this.pair ? " This list is from before." : ""}`);
    }
  }

  /** A note of the list became private. */
  private hide(): void {
    const { pair } = this, rows = pair && this.listed.hide(pair.rows);
    if (!pair || !rows || rows.every((row, i) => row === pair.rows[i])) return;
    this.pair = { ...pair, rows };
    this.draw();
  }

  /** The person's choice is about the passage on the screen, in the question that stands there. */
  private change(which: Which, ref: PassageRef, of: QuerySpec, back: boolean): Promise<void> {
    return this.work(back ? "Putting it back…" : "Taking it out…", async signal => {
      const now = await this.questions.find(this.refs[which]!), update = choose(this.host, now, of, ref, back);
      if (now.tried) now.tried.write(update); else await this.host.writeChoices(now.file!, update);
      this.undo = back ? undefined : { which, ref, spec: of };
      const did = back ? `It is back in the ${NAMES[which]} question.` : `Taken out of the ${NAMES[which]} question.`;
      this.behind = false;
      const pair = await this.ask(signal).catch((error: unknown) => said(error));
      signal.throwIfAborted();
      if (typeof pair !== "string") await this.show(pair, signal);
      return `${did} ${typeof pair === "string" ? `${pair} This list is from before.` : this.summary(pair)}`;
    });
  }
  private async putBack(): Promise<void> {
    const { undo } = this;
    if (!undo) return;
    await this.change(undo.which, undo.ref, undo.spec, true);
    this.lookButton.focus();
  }

  /** Not `save`: whoever saves all open views calls that name on each of them. */
  private saveShared(): Promise<void> {
    const typing = watchTyping(this.contentEl);
    return this.work("Saving…", async signal => {
      const seen = this.pair;
      if (!seen) return undefined;
      const now = await this.ask(signal);
      signal.throwIfAborted();
      if (now.sign !== seen.sign) { await this.show(now, signal); return "Your notes or the questions changed, so nothing was saved. This is the new list. Look at it, then save."; }
      const [first, second] = now.sides, shared = now.rows.filter(({ only }) => only === undefined);
      const file = await bakeShared(this.app, shared, [{ words: first.question.words, path: first.question.file?.path }, { words: second.question.words, path: second.question.file?.path }], Boolean(first.secret ?? second.secret), { signal, onWait: pending => this.say(`Saving. Waiting for ${pending} source links.`) }).catch((error: unknown) => { throw error instanceof PendingSave ? new Error("Obsidian does not know the new block IDs yet, so there is no note. Select Save again in a moment. The IDs are safe to keep.") : error; });
      const typed = typing.typed(), open = () => { void openInFront(this.app, file); };
      if (typed) offerNote(`Saved in ${file.path}. The note did not open, because you were typing. `, open); else open();
      return `Saved ${count(shared.length)} in ${file.path}.${first.secret ?? second.secret ? " The note is private too, because it repeats the words of a private question." : ""}`;
    }).finally(() => typing.stop());
  }

  private say(text: string): void { this.status.setText(text); }
  private summary({ rows }: Pair): string {
    const of = (only?: Which) => rows.filter(row => row.only === only), close = rows.filter(({ near }) => near).length;
    return `Both show ${count(of().length)}. Only the first shows ${of(0).length}, only the second shows ${of(1).length}.${close ? ` Of those, ${close} ${close === 1 ? "is" : "are"} close in the other one.` : ""}`;
  }

  /** The names that are known before both sides are chosen. */
  private async nameChosen(): Promise<void> {
    this.list.empty();
    const names = await Promise.all(this.refs.map(async ref => ref && this.questions.find(ref).then(({ words }) => words, said)));
    names.forEach((name, i) => { if (name) this.words[i].setText(name); });
    this.describe();
    this.say(this.refs[0] ? "Now choose the second question." : this.refs[1] ? "Now choose the first question." : "Choose two questions.");
  }

  /** What stands around the list. */
  private describe(): void {
    const { pair, busy } = this, off = (button: HTMLElement, is: boolean) => button.setAttribute("aria-disabled", String(is)), shared = pair?.rows.filter(({ only }) => only === undefined).length ?? 0;
    for (const which of [0, 1] as const) {
      const side = pair?.sides[which], ref = this.refs[which];
      if (side) this.words[which].setText(side.question.words);
      off(this.picks[which], busy); this.opens[which].hidden = !ref;
      this.heads[which].setText(!side ? "" : [side.question.file?.path ?? "You are trying it. It is in no note yet.", `Shows ${count(side.answer.shown.length)}.`, side.secret && `Private: ${side.secret}. Jev gets nothing of it.`].filter(Boolean).join(" · "));
    }
    this.saveButton.setText(shared ? `Save the ${count(shared)} that both show` : "Save what both show");
    this.saveButton.hidden = this.lookButton.hidden = !pair && !(this.refs[0] && this.refs[1]);
    off(this.saveButton, busy || !shared); off(this.lookButton, busy); off(this.undoButton, busy);
    this.undoButton.hidden = !this.undo;
    if (!this.refs[0] && !this.refs[1]) this.say("Choose two questions. You see which passages both show, and which only one shows. Nothing goes to Jev, and nothing is written.");
  }

  /** Put a list on the screen. It can be older than the last word that was typed, so its notes are asked about here. */
  private async show(pair: Pair, signal: AbortSignal): Promise<void> {
    const rows = await this.listed.ask(pair.rows);
    signal.throwIfAborted();
    this.pair = { ...pair, rows }; this.newer = undefined; this.draw(); this.describe();
  }
  private draw(): void {
    const { list, contentEl: el } = this, pair = this.pair!, open = openFolds(list), closed = new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>("details.qq-pair-group:not([open])")).map(({ dataset }) => dataset.qqFold)), top = el.scrollTop, focused = list.contains(list.ownerDocument.activeElement);
    this.moves.during(() => {
      list.empty();
      for (const note of pair.notes) list.createEl("p", { cls: "qq-status", text: note });
      list.createEl("p", { cls: "qq-status", text: "The lists give places, not scores. Each question has its own measure, so its scores cannot be compared with those of the other one." });
      this.group(list, "both", "Both show", pair, undefined, open, closed);
      const apart = list.createDiv({ cls: "qq-pair-apart" });
      for (const which of [0, 1] as const) this.group(apart, NAMES[which], `Only the ${NAMES[which]} shows`, pair, which, open, closed);
      el.scrollTop = top;
    });
    // The button that was pressed is gone with its row.
    if (focused) (this.undo ? this.undoButton : this.lookButton).focus({ preventScroll: true });
  }
  private group(parent: HTMLElement, name: string, title: string, { rows, sides }: Pair, only: Which | undefined, open: ReadonlySet<string | undefined>, closed: ReadonlySet<string | undefined>): void {
    const mine = rows.filter(row => row.only === only), el = parent.createEl("details", { cls: "qq-pair-group" }), id = `qq-pair-${++ids}`;
    el.dataset.qqFold = name;
    el.open = !closed.has(name);
    el.createEl("summary", { text: `${title} ${count(mine.length)}` });
    if (only !== undefined) el.createDiv({ cls: "qq-status qq-pair-words", text: `“${sides[only].question.words}”` });
    if (!mine.length) { el.createEl("p", { cls: "qq-status", text: "None." }); return; }
    const items = el.createDiv({ attr: { role: "list", id } });
    for (const row of mine) this.row(items, row, sides, open);
  }
  private row(parent: HTMLElement, { key, file, block, secret, words, places, refs, about, only, mark }: PairRow, sides: Pair["sides"], open: ReadonlySet<string | undefined>): void {
    const el = parent.createDiv({ cls: "qq-change", attr: { role: "listitem" } }), id = `qq-pair-${++ids}`;
    el.dataset.qqRow = key;
    const link = el.createDiv({ cls: "qq-change-path" }).createEl("a", { text: file?.path ?? block.path, href: "#", attr: { "data-qq-action": "source" } });
    link.addEventListener("click", event => { event.preventDefault(); this.openNote(file?.path ?? block.path, Math.max(0, block.lineStart - 1)); });
    showWords(el.createDiv({ attr: { id } }), { key, secret, words }, open);
    const place = places.flatMap((at, i) => at === undefined ? [] : [`${at} of ${sides[i].answer.shown.length}${only === undefined ? ` in the ${NAMES[i]}` : ""}`]);
    for (const line of [`Place ${place.join(", ")}.`, ...about, ...(mark === "Held back from Jev:" ? ["Held back from Jev."] : [])]) el.createDiv({ cls: "qq-status", text: line });
    const acts = el.createDiv({ cls: "qq-change-acts" });
    for (const which of [0, 1] as const) {
      const ref = refs[which];
      if (!ref) continue;
      const button = acts.createEl("button", { text: `Take out of the ${NAMES[which]}`, attr: { type: "button", "data-qq-action": `take-out-${NAMES[which]}`, "aria-describedby": id } });
      button.addEventListener("click", () => { if (!this.busy) void this.change(which, ref, sides[which].spec, false); });
    }
  }
}
