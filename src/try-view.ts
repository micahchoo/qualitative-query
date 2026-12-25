import { ItemView, Notice, TFile, type TAbstractFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { createUniqueNote, freePath } from "./notes";
import { QueryView, type Draft, type QueryViewHost } from "./query-view";
import { askedKey, sameQuestion, type Scopes } from "./scope";
import type { TryDoor } from "./builder";
import { Arrivals, onePress } from "./one-press";
import { withMark, type PrivateNotes } from "./private-notes";
import type { OpenTry, Question } from "./questions";
import { SavedNotes, type Saved } from "./saved-notes";
import { MAX_TRIES, Tries, type ClosedTries, type Try } from "./tries";
import type { Block } from "./types";
import { AGAINST, blockOf, isBlank, nameOf, PRESETS, readable, titleOf, usualLimit, type Wording } from "./wording";
import { WordingFields } from "./wording-fields";

export const TRY_VIEW = "qualitative-query-try";

export interface TryHost extends QueryViewHost, TryDoor {
  scopes: Pick<Scopes, "words" | "look">;
  privacy: Pick<PrivateNotes, "origin" | "origins">;
  /** The tries that were closed last without a save, until Obsidian closes. */
  lastClosed(): ClosedTries | undefined;
  forgetClosed(closed: ClosedTries): void;
  /** Put this question beside another one. */
  openPair(first: Question): Promise<void>;
  /** The words, the rules or the choices of a try are others now. */
  triesChanged(): void;
}

/** So long after the last letter the search begins. */
const PAUSE_MS = 200;
/** So long after the last letter a screen reader is told the answer, at least. A person who types on wants to hear the letters. */
const TELL_MS = 1_500;
/** Someone who types slowly gets twice the time between two letters, and not more than this. */
const SLOW_MS = 4_000;
/** Scores of another try come in groups. */
const SCORES_MS = 800;
const NAMED = 25;
/** So many passages more with each press, and the most that a question can show. */
const MORE = 12, MOST = 100;
/** Obsidian shows an `aria-label` as a tooltip, which covers what is below. A name by an id is only for a screen reader. */
let ids = 0, tabs = 0;
const newId = (): string => `qq-try-${++ids}`;
const count = (of: number): string => `${of.toLocaleString()} passage${of === 1 ? "" : "s"}`;
const meets = (a: Block, b: Block): boolean => a.path === b.path && a.lineStart <= b.lineEnd && b.lineStart <= a.lineEnd;
const quoted = (wording: Wording): string => { const title = titleOf(wording); return `“${title.length > 80 ? `${title.slice(0, 79).trimEnd()}…` : title || "no words"}”`; };

/**
 * A tab where a person tries the words of a question. The passages come while they type, and nothing is written until
 * they save.
 *
 * The fields are drawn once and filled only when the person goes to another try. The answer lives below them in an
 * element of its own, so no answer, late or not, can touch a word, the focus or the place of a field.
 */
export class TryView extends ItemView {
  private readonly tries = new Tries();
  private readonly tab = ++tabs;
  private readonly notes: SavedNotes;
  private view?: QueryView;
  private words!: HTMLTextAreaElement;
  private wordsName!: HTMLElement;
  private moreButton!: HTMLElement;
  private fields!: WordingFields;
  private rules!: HTMLElement;
  private carried!: HTMLElement;
  private saveButton!: HTMLButtonElement;
  private keepButton!: HTMLButtonElement;
  private status!: HTMLElement;
  private live!: HTMLElement;
  private said!: HTMLElement;
  private bringBack!: HTMLElement;
  private listEl!: HTMLElement;
  private elsewhere!: HTMLDetailsElement;
  private pause?: number;
  private later?: number;
  private waiting: string | null = null;
  private saving?: Promise<void>;
  /** What each try finds, when that is known for the notes as they are now. Null: it cannot be answered. */
  private readonly found = new Map<number, Block[] | null>();
  private comparing?: AbortController;
  private drawnElsewhere = "";
  /** The answer that was said last, and the one that waits to be said. */
  private told?: string;
  private telling?: number;
  private typedAt = -SLOW_MS;
  private tellAfter = TELL_MS;
  private lastGap = 0;
  /** The tab is behind another one. Notes that change meanwhile are looked at when it comes to the front. */
  private asleep = false;
  private missed = false;
  private listMoves!: Arrivals;

  constructor(leaf: WorkspaceLeaf, private readonly host: TryHost) {
    super(leaf);
    this.notes = new SavedNotes(this.app, host.texts, () => host.settings.queryFolder, this.tries);
  }

  getViewType(): string { return TRY_VIEW; }
  getDisplayText(): string { return "Try a question"; }
  getIcon(): string { return "search"; }

  /** Obsidian keeps this with the tab. So the words of an open tab are there after a restart, and those of a closed one are not. */
  getState(): Record<string, unknown> { return { ...super.getState(), ...this.tries.state() }; }
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    // The state comes a moment after the tab is there. Words that a person typed in that moment stay, and those of the state are offered.
    const { words, changed } = this.notes.unsaved(), typed = words.length + changed.length > 0, kept = JSON.stringify(this.tries.state()), came = new Tries();
    if (came.load(state, this.host.privacy.origins) && JSON.stringify(came.state()) !== kept) {
      if (!typed) { if (this.tries.load(state, this.host.privacy.origins)) { void this.lookAtNotes(); this.arrived(); } } else await this.tellClosed(came);
    }
    await super.setState(state, result);
  }

  onOpen(): Promise<void> {
    const { contentEl: el } = this;
    el.empty();
    el.addClass("qq-try");
    const top = el.createDiv({ cls: "qq-try-top" }), named = (name: string) => { const id = newId(), label = top.createSpan({ text: name, attr: { id, hidden: "" } }); return { label, name: { "aria-labelledby": id } }; }, button = (parent: HTMLElement, action: string, text: string, press: () => void) => {
      const made = parent.createEl("button", { text, attr: { type: "button", "data-qq-action": action } });
      this.registerDomEvent(made, "click", () => { if (made.getAttribute("aria-disabled") !== "true") press(); });
      return made;
    };
    const asked = named("Question");
    this.wordsName = asked.label;
    this.words = top.createEl("textarea", { cls: "qq-try-words", attr: { rows: "2", ...asked.name } });
    this.registerDomEvent(this.words, "input", () => this.changed({ question: this.words.value }));
    this.registerDomEvent(this.words, "keydown", event => {
      if (event.key !== "Enter" || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (!event.repeat) this.keep();
    });
    const row = top.createDiv({ cls: "qq-send-actions" });
    this.saveButton = button(row, "save-question", "Save question", () => { void this.saveQuestion(); });
    this.saveButton.addClass("mod-cta");
    this.keepButton = button(row, "keep-try", "Keep, and try other words", () => this.keep());
    this.status = top.createEl("p", { cls: "qq-status qq-try-status" });
    this.live = top.createDiv({ cls: "qq-live", attr: { role: "status" } });
    this.said = top.createEl("p", { cls: "qq-status", attr: { role: "status" } });
    this.bringBack = top.createEl("p", { cls: "qq-status" });
    this.said.hidden = this.bringBack.hidden = true;
    this.listEl = top.createEl("ul", { cls: "qq-try-list", attr: named("Your tries").name });
    const rules = top.createEl("details", { cls: "qq-try-rules" });
    this.rules = rules.createEl("summary");
    this.carried = rules.createEl("p", { cls: "qq-status" });
    this.fields = new WordingFields(rules, this.host.scopes, () => this.tries.now.wording, change => this.changed(change), true);
    const answer = el.createDiv({ cls: "qq-try-answer" });
    const passages = answer.createDiv();
    this.moreButton = button(answer.createDiv({ cls: "qq-try-more" }), "more-near", `Show ${MORE} more`, () => this.changed({ limit: Math.min(MOST, (this.tries.now.wording.limit ?? 0) + MORE) }));
    this.view = this.addChild(new QueryView(this.host, passages, "", undefined, undefined, this.draft));
    this.elsewhere = answer.createEl("details", { cls: "qq-try-elsewhere" });
    this.elsewhere.hidden = true;
    // The passages have their own guard. The list moves with a message or a wrapped line above it, and the fold with the passages.
    this.listMoves = this.guard(top, top, [top]);
    this.guard(answer, this.elsewhere, [passages, this.elsewhere]);
    this.guard(answer, this.moreButton.parentElement!, [passages]);
    const changed = ({ path }: TAbstractFile) => { if (this.tries.notes.includes(path)) void this.lookAtNotes([path]); }, { vault } = this.app;
    this.registerEvent(vault.on("create", changed)); this.registerEvent(vault.on("modify", changed)); this.registerEvent(vault.on("delete", changed));
    this.registerEvent(vault.on("rename", (file, from) => { if (this.tries.renamed(from, file.path)) this.keepLayout(); changed(file); }));
    this.sleepWhenHidden();
    // Obsidian writes its layout some time after a change. The last words must not wait for that when it closes.
    this.registerEvent(this.app.workspace.on("quit", tasks => { const layout = this.app.workspace.requestSaveLayout.run(); if (layout) tasks.addPromise(layout); }));
    this.fill();
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.closed = true;
    window.clearTimeout(this.pause); window.clearTimeout(this.later); window.clearTimeout(this.telling);
    this.comparing?.abort();
    this.host.triesChanged();
    // When the plugin stops, Obsidian closes the view first and says so later. The tab then keeps the words.
    void Promise.resolve(this.saving).then(() => window.setTimeout(() => { if (!this.host.stopped) void this.tellClosed(this.tries); }));
    return Promise.resolve();
  }
  private closed = false;

  /** Asks the notes at this moment, whatever the screen said before. */
  private async tellClosed(tries: Tries): Promise<void> {
    const notes = tries === this.tries ? this.notes : new SavedNotes(this.app, this.host.texts, () => this.host.settings.queryFolder, tries);
    if (tries.notes.length) await notes.look();
    const { words, changed } = notes.unsaved();
    if (words.length + changed.length && !this.host.stopped) this.host.closedTry({ state: tries.state(), words, changed });
  }

  /** A note of this tab changed, or the tab came back with notes that nobody has read yet. */
  private async lookAtNotes(paths?: readonly string[]): Promise<void> { await this.notes.look(paths); if (!this.closed) this.describe(); }

  private sleepWhenHidden(): void {
    if (typeof ResizeObserver !== "function") return;
    const { contentEl: el } = this, seen = () => {
      const { asleep } = this;
      this.asleep = el.clientWidth === 0 || el.clientHeight === 0;
      if (this.asleep) {
        this.comparing?.abort();
        // The comparison ends here, before all is known. It begins again when somebody can see it.
        this.missed ||= this.tries.all.some(one => one !== this.tries.now && !this.found.has(one.id));
      }
      if (this.asleep || !asleep || !this.missed) return;
      this.missed = false;
      void this.view?.ask();
    }, size = new ResizeObserver(seen);
    size.observe(el);
    this.register(() => size.disconnect());
  }

  /** The tries of this tab that have words. */
  openTries(): OpenTry[] { return this.tries.all.filter(({ wording }) => !isBlank(wording)).map(one => this.openTry(one)); }
  /** The one in the fields, when it has words. */
  inFields(): OpenTry | undefined { const { now } = this.tries; return isBlank(now.wording) ? undefined : this.openTry(now); }
  private openTry(one: Try): OpenTry {
    const { wording, from } = one;
    return { key: `${this.tab}:${one.id}`, words: titleOf(wording), asked: { path: freePath(this.app, this.host.settings.queryFolder, nameOf(wording)), text: this.tries.text(wording), block: blockOf(wording), from },
      write: update => { this.choose(update); this.keepLayout(); this.describe(); void this.view?.choicesChanged(); } };
  }
  /** Put this try in the fields. False when it is not one of this tab. */
  showTry(key: string): boolean {
    const one = this.tries.all.find(({ id }) => `${this.tab}:${id}` === key);
    if (one && one !== this.tries.now) this.go(one.id);
    return one !== undefined;
  }

  focusWords(): void { this.words.focus(); }

  /** One press acts once, and not on a control that has just come under the pointer. */
  private guard(root: HTMLElement, controls: HTMLElement, sized: HTMLElement[]): Arrivals {
    const arrivals = new Arrivals(root, controls);
    this.register(onePress(controls, { untimely: (_event, control) => arrivals.justCame(control) }));
    arrivals.during(() => {});
    if (typeof ResizeObserver === "function") {
      const sizes = new ResizeObserver(() => arrivals.resized());
      for (const el of sized) sizes.observe(el);
      this.register(() => sizes.disconnect());
    }
    return arrivals;
  }

  private readonly draft: Draft = ((view: TryView): Draft => ({
    get path() { return freePath(view.app, view.host.settings.queryFolder, nameOf(view.tries.now.wording)); },
    get text() { return view.tries.text(); },
    get block() { const { wording } = view.tries.now; return isBlank(wording) ? undefined : blockOf(wording); },
    get from() { return view.tries.now.from; },
    startEmpty: () => view.startEmpty(),
    against: () => view.startAgainst(),
    beside: () => { const tried = view.inFields(); if (tried) view.host.openPair({ words: tried.words, asked: tried.asked, tried }).catch(error => view.say(error instanceof Error ? error.message : String(error))); },
    write: update => { view.choose(update); view.keepLayout(); view.describe(); },
    waiting: text => { view.waiting = text; view.describe(); },
    outdated: () => { view.comparing?.abort(); view.found.clear(); view.missed ||= view.asleep; },
    get asleep() { return view.asleep; },
    drawn: () => view.drawn(),
    scored: question => view.scored(question),
  }))(this);

  /** A choice belongs to the words and the rules, so another try that asks the same in another place changes with it. */
  private choose(update: (text: string) => string): void {
    const { tries } = this, words = tries.all.filter(({ wording }) => !isBlank(wording)), before = words.map(({ wording }) => tries.toSave(wording));
    tries.write(update);
    this.notes.agree();
    const changed = words.filter(({ wording }, at) => tries.toSave(wording) !== before[at]);
    for (const { id } of changed) this.found.delete(id);
    if (changed.some(one => one !== tries.now)) this.compare();
    if (changed.length) this.host.triesChanged();
  }

  /** The person typed. Everything that follows from it comes later, so that no key waits. */
  private changed(change: Partial<Wording>): void {
    this.tries.change(change);
    const at = performance.now(), gap = at - this.typedAt;
    // Two slow letters in a row are slow typing. One is only a pause.
    this.tellAfter = Math.min(SLOW_MS, Math.max(TELL_MS, 2 * Math.min(gap, this.lastGap)));
    this.lastGap = gap < SLOW_MS ? gap : 0;
    this.typedAt = at; window.clearTimeout(this.telling);
    this.found.delete(this.tries.now.id);
    this.comparing?.abort();
    this.view?.typed();
    this.noBeside();
    window.clearTimeout(this.pause);
    this.pause = window.setTimeout(() => { void this.view?.ask(); }, PAUSE_MS);
    this.hush();
    this.describe();
    this.keepLayout();
    this.host.triesChanged();
  }

  private keepLayout(): void { void this.app.workspace.requestSaveLayout(); }

  /** Another wording came into the fields as a whole. */
  private arrived(): void { this.noBeside(); this.fill(); this.view?.typed(); void this.view?.ask(); this.keepLayout(); }
  private fill(): void {
    if (!(this.words as HTMLTextAreaElement | undefined)) return;
    this.words.value = this.tries.now.wording.question;
    this.fields.fill();
    this.describe();
  }

  /** Remember what the try in the fields finds, before another one takes its place. */
  private leave(): void { const { fresh } = this.view!; if (fresh) this.found.set(this.tries.now.id, fresh.map(({ judgement }) => judgement.candidate)); }

  private keep(): void {
    if (isBlank(this.tries.now.wording)) return;
    this.leave();
    if (!this.tries.keep()) { this.say(this.tries.full ? `This tab holds ${MAX_TRIES} tries, and no more. Take one out first.` : "These words are in your tries already. Change them, and the passages follow."); return; }
    this.hush();
    this.speak("Kept. Type other words.");
    this.describe(); this.drawn(); this.keepLayout();
    this.words.focus(); this.words.select();
  }

  /** The other try stays in the list, so nothing is lost. */
  private startEmpty(): void {
    this.leave();
    if (!this.tries.empty()) { this.say(`This tab holds ${MAX_TRIES} tries, and no more. Take one out first.`); return; }
    this.listMoves.during(() => { this.hush(); this.arrived(); });
    this.words.focus();
  }

  /** The sentence is for the person to write. The question stays in the list, so what only this try finds is marked. */
  private startAgainst(): void {
    this.leave();
    if (!this.tries.against()) { this.say(`This tab holds ${MAX_TRIES} tries, and no more. Take one out first.`); return; }
    this.listMoves.during(() => { this.hush(); this.arrived(); });
    this.words.focus();
  }

  private go(id: number): void {
    this.leave();
    if (!this.tries.go(id)) return;
    this.listMoves.during(() => { this.hush(); this.arrived(); });
  }

  private takeOut(one: Try, row: HTMLElement): void {
    const focused = row.contains(row.ownerDocument.activeElement), out = this.tries.takeOut(one.id);
    if (!out) return;
    this.listMoves.during(() => {
      this.say(`Taken out: ${quoted(out.wording)}. `, "Put back", () => this.listMoves.during(() => { this.say(this.tries.putBack(out) ? "" : `This tab holds ${MAX_TRIES} tries, and no more. Take one out first.`); this.drawn(); }));
      this.drawn();
    });
    this.keepLayout();
    if (focused) this.said.querySelector("button")?.focus();
  }

  /** A message about what is over goes away. One that offers a way back stays until the next message. */
  private hush(): void { if (!this.said.querySelector("button")) this.say(""); }
  private say(text: string, action?: string, press?: () => void): void {
    const focused = this.said.contains(this.said.ownerDocument.activeElement);
    this.said.setText(text);
    this.said.hidden = !text;
    if (action && press) this.said.createEl("button", { text: action, attr: { type: "button" } }).addEventListener("click", press);
    else if (focused) this.words.focus();
  }

  /** The note says what stood in the fields and what was chosen on the screen at the press, whatever is typed after it.
   *  Not named `save`: Obsidian and other plugins call that on a view to write its file, and nobody pressed a button then. */
  private saveQuestion(): Promise<void> {
    return this.saving ??= this.write().catch((error: unknown) => { this.say(`Not saved. ${error instanceof Error ? error.message : String(error)}`); }).finally(() => { this.saving = undefined; this.describe(); });
  }
  private async write(): Promise<void> {
    const { wording, from } = this.tries.now;
    if (isBlank(wording)) return;
    await this.view?.chosen();
    // The person can type on by now. This is about the words and the choices of the press.
    const text = this.tries.toSave(wording);
    if (this.tries.notes.length) await this.notes.look();
    const saved = this.notes.holding(wording, text);
    let file = saved?.file;
    if (!file || saved?.changed) {
      // The new note has a name and a folder of its own, so it would not be private by itself. Its words came from a note that is, so it gets the mark, and the person can delete it.
      const before = file?.path, kept = from === undefined ? undefined : await this.host.privacy.origin(from), folder = this.host.settings.queryFolder, note = kept ? withMark(freePath(this.app, folder, nameOf(wording)), text) : text;
      file = await createUniqueNote(this.app, folder, nameOf(wording), note);
      this.tries.savedIn(file.path, text);
      await this.notes.look([file.path]);
      this.keepLayout();
      this.say([`Saved as ${file.path}.`, kept && `The new note is private too, because ${kept}.${note === text ? "" : " To let Jev read it, delete #private in it."}`, before && `${before} asks the same, with the passages as they are there.`, "This tab stays open for more tries."].filter(Boolean).join(" "));
    }
    await this.app.workspace.getLeaf("tab").openFile(file, { state: { mode: "preview" } });
  }

  /** What stands around the answer: the buttons, the line under them and the list. */
  private describe(): void {
    const { tries, view } = this, { now } = tries, blank = isBlank(now.wording), answer = view?.answer, there = answer !== undefined && (this.waiting === null || view?.fresh !== undefined), older = view?.older(), against = now.wording.lookFor === AGAINST, saved = this.notes.holding(now.wording);
    this.wordsName.setText(against ? "Your sentence" : "Question");
    this.words.placeholder = against ? "People do better work when they work from home." : "How does solitude differ from loneliness?";
    this.moreButton.parentElement!.hidden = !against || !view?.more || (now.wording.limit ?? MOST) >= MOST;
    this.saveButton.setAttribute("aria-disabled", String(blank || this.saving !== undefined));
    this.saveButton.setText(!saved ? "Save question" : saved.changed ? "Save as another note" : "Open the saved question");
    this.keepButton.setAttribute("aria-disabled", String(blank));
    const text = blank && against ? "Write one sentence that you hold for true. The passages near it come while you type, and nothing is saved."
      : blank ? "Type a question. The passages come while you type, and nothing is saved until you select Save question."
      : older !== undefined ? `Looking. The passages below answer the older words: “${older}”.`
      : view?.failed ? "This question has no answer now. The reason is below."
      : !answer ? "Looking for passages…"
      : !there ? "Looking again. The passages below are from before a note changed."
      : `${count(answer.length)}.${saved ? ` ${savedAs(saved)}` : this.notes.reading ? "" : " Not saved."}`;
    this.status.setText(text);
    if (!this.notes.reading && (there || (!blank && view?.failed))) this.tell(`${text}\n${blockOf(now.wording)}`, text.replace(/(passages?)\./, `$1 for “${titleOf(now.wording).replace(/\$/g, "$$$$")}”.`));
    const { lookFor, folder, tag, period, limit, threshold, adjacent, context } = now.wording, place = [folder, tag, period].map(line => line.replace(/\s*\n\s*/g, ", ").trim()).filter(Boolean).join(" · ");
    this.rules.setText(`Rules and place: ${PRESETS[lookFor]?.name ?? "as in the saved question"} · ${place || "the whole vault"}`);
    const carried = [limit !== undefined && lookFor !== AGAINST && limit !== usualLimit(lookFor) && `limit: ${limit}`, threshold !== undefined && threshold !== 0.5 && `threshold: ${threshold}`, adjacent && `adjacent: ${adjacent}`, context.length && `context: ${context.join(", ")}`].filter(Boolean).join(" · ");
    this.carried.setText(carried && `Also from the saved question: ${carried}.`);
    this.carried.hidden = !carried;
    this.offerClosed(blank && tries.all.length === 1);
    this.drawList();
  }

  /**
   * Say an answer once. An answer to other words is news also when it has as many passages, so the words are in it.
   * It waits for a pause in the typing, and only the last one is said.
   */
  private tell(answer: string, text: string): void {
    window.clearTimeout(this.telling);
    if (answer === this.told) return;
    this.telling = window.setTimeout(() => { this.told = answer; this.speak(text); }, Math.max(0, this.typedAt + this.tellAfter - performance.now()));
  }
  /** A screen reader is silent about a text that stands there already. */
  private speak(text: string): void { this.live.setText(this.live.textContent === text ? `${text}\u00A0` : text); }

  private offerClosed(free: boolean): void {
    const closed = free ? this.host.lastClosed() : undefined;
    this.bringBack.hidden = !closed;
    if (!closed) { this.bringBack.setText(""); return; }
    this.bringBack.setText(`${closedText(closed)} `);
    this.bringBack.createEl("button", { text: "Bring it back", attr: { type: "button" } }).addEventListener("click", () => {
      if (!isBlank(this.tries.now.wording) || !this.tries.load(closed.state, this.host.privacy.origins)) return;
      this.host.forgetClosed(closed);
      void this.lookAtNotes(); this.arrived(); this.words.focus();
    });
  }

  private readonly rows = new Map<number, { el: HTMLElement; words: HTMLElement; about: HTMLElement; out: HTMLElement }>();
  /** A row is drawn once and then only changed, so that it keeps the focus and its place under a pointer. */
  private drawList(): void {
    const { all, now } = this.tries, here = this.view?.answer?.map(({ judgement }) => judgement.candidate);
    this.listEl.hidden = all.length < 2;
    for (const [id, { el }] of this.rows) if (!all.some(one => one.id === id)) { el.remove(); this.rows.delete(id); }
    all.forEach((one, at) => {
      let row = this.rows.get(one.id);
      if (!row) {
        const el = createEl("li"), words = el.createEl("button", { cls: "qq-try-go", attr: { type: "button", "data-qq-action": "go-try" } }), about = el.createSpan({ cls: "qq-status" }), out = el.createEl("button", { text: "Take out", attr: { type: "button", "data-qq-action": "take-out-try" } });
        words.addEventListener("click", () => this.go(one.id));
        out.addEventListener("click", () => this.takeOut(one, el));
        // Each “Take out” says which words it takes out.
        words.id = newId(); out.id = newId(); out.setAttribute("aria-labelledby", `${out.id} ${words.id}`);
        el.dataset.qqRow = String(one.id);
        this.rows.set(one.id, row = { el, words, about, out });
      }
      if (this.listEl.children[at] !== row.el) this.listEl.insertBefore(row.el, this.listEl.children[at] ?? null);
      const saved = this.notes.holding(one.wording), current = one === now, blocks = current ? here : this.found.get(one.id), away = !current && here && blocks ? blocks.filter(block => !here.some(other => meets(block, other))).length : 0;
      row.words.setText(titleOf(one.wording) || "No words yet");
      row.words.setAttribute("aria-current", String(current));
      row.out.toggleClass("qq-held", current);
      row.about.setText([this.rulesOf(one.wording), blocks === null ? "Cannot be answered now." : blocks ? `${count(blocks.length)}${away ? `, ${away} not in the answer below` : ""}` : !isBlank(one.wording) && "…", saved && (saved.changed ? "Saved, without your last changes" : "Saved")].filter(Boolean).join(" · "));
    });
  }
  /** Of a try, what its words do not say. */
  private rulesOf({ lookFor, include, exclude, folder, tag, period }: Wording): string {
    return [lookFor !== "relevant" && (PRESETS[lookFor]?.name ?? "Own rules"), (include || exclude) && lookFor in PRESETS && "Refined", ...[folder, tag, period].map(line => line.replace(/\s*\n\s*/g, ", ").trim())].filter(Boolean).join(" · ");
  }

  /** An answer is on the screen. What other tries find is looked up after that, one at a time. */
  private drawn(): void {
    this.describe();
    const { view } = this;
    if (!view) return;
    if (view.fresh) this.leave(); else this.found.delete(this.tries.now.id);
    // The words are safe now, whatever happens to the app.
    void this.app.workspace.requestSaveLayout.run();
    this.compare();
  }

  /** Jev judged passages of this question. Another try of this tab can be the one that asked. */
  private scored(question: string): void {
    if (!this.tries.all.some(one => one !== this.tries.now && !isBlank(one.wording) && asksThat(one.wording, question))) return;
    window.clearTimeout(this.later);
    this.later = window.setTimeout(() => { this.found.clear(); this.drawn(); }, SCORES_MS);
  }

  private compare(): void {
    this.comparing?.abort();
    const run = this.comparing = new AbortController(), { now, all } = this.tries, others = all.filter(one => one !== now);
    const show = () => { this.drawList(); this.drawBeside(others); };
    show();
    const missing = others.filter(({ id }) => !this.found.has(id));
    if (!missing.length) return;
    if (this.asleep) { this.missed = true; return; }
    void (async () => {
      for (const { id, wording, from } of missing) {
        let blocks: Block[] | null;
        try {
          blocks = isBlank(wording) ? [] : (await this.view!.answerTo({ path: freePath(this.app, this.host.settings.queryFolder, nameOf(wording)), text: this.tries.text(wording), block: blockOf(wording), from }, run.signal)).map(({ judgement }) => judgement.candidate);
        } catch { blocks = null; }
        if (run.signal.aborted) return;
        this.found.set(id, blocks);
        show();
      }
    })();
  }

  /** What stands beside this answer is said of the words in the fields. */
  private beside = false;
  private noBeside(): void { this.beside = false; this.view?.onlyHere(undefined); if (this.elsewhere as HTMLElement | undefined) this.elsewhere.hidden = true; }

  /** Which passages only this try finds, and which it does not find. Only when all tries are known. */
  private drawBeside(others: Try[]): void {
    const here = this.view?.answer?.map(({ judgement }) => judgement.candidate), lists = others.map(({ id, wording }) => ({ wording, blocks: this.found.get(id) }));
    // Notes changed, and the other tries are being looked up again: what is said stays until all are known, with a focus in it.
    if (here && this.beside && lists.some(({ blocks }) => blocks === undefined) && !lists.some(({ blocks }) => blocks === null)) return;
    if (!here || !others.length || lists.some(({ blocks }) => !blocks)) { this.noBeside(); return; }
    this.beside = true;
    const known = lists as Array<{ wording: Wording; blocks: Block[] }>;
    this.view!.onlyHere(new Set(here.filter(block => !known.some(({ blocks }) => blocks.some(other => meets(block, other)))).map(({ id }) => id)));
    const away: Array<{ block: Block; from: Wording[] }> = [];
    for (const { wording, blocks } of known) for (const block of blocks) {
      if (here.some(other => meets(block, other))) continue;
      const same = away.find(other => meets(other.block, block));
      if (same) { if (!same.from.includes(wording)) same.from.push(wording); } else away.push({ block, from: [wording] });
    }
    const now = JSON.stringify(away.map(({ block, from }) => [block.id, block.text, from.map(titleOf)]));
    this.elsewhere.hidden = !away.length;
    if (now === this.drawnElsewhere) return;
    this.drawnElsewhere = now;
    const focused = this.elsewhere.contains(this.elsewhere.ownerDocument.activeElement);
    this.elsewhere.empty();
    this.elsewhere.createEl("summary", { text: `${count(away.length)} of your other tries ${away.length === 1 ? "is" : "are"} not in this answer` });
    const list = this.elsewhere.createEl("ul");
    for (const { block, from } of away.slice(0, NAMED)) {
      const item = list.createEl("li"), link = item.createEl("a", { text: block.path, href: "#" });
      link.addEventListener("click", event => {
        event.preventDefault();
        const file = this.app.vault.getAbstractFileByPath(block.path);
        if (file instanceof TFile) void this.app.workspace.getLeaf("tab").openFile(file, { eState: { line: Math.max(0, block.lineStart - 1) } });
      });
      item.createDiv({ cls: "qq-excerpt", text: block.text.replace(/\s+/g, " ").trim() });
      item.createDiv({ cls: "qq-status", text: `Found with: ${from.map(quoted).join(", ")}` });
    }
    if (away.length > NAMED) list.createEl("li", { text: `and ${(away.length - NAMED).toLocaleString()} more` });
    if (focused) this.elsewhere.querySelector("summary")?.focus();
  }
}

function asksThat(wording: Wording, question: string): boolean { const spec = readable(wording); return spec !== undefined && sameQuestion(askedKey(spec), question); }
const savedAs = ({ file, changed }: Saved): string => changed ? `Saved as ${file.path}, but without what you changed in its passages here.` : `Saved as ${file.path}.`;

/** What was in no note when a tab closed. */
function closedText({ words, changed }: ClosedTries): string {
  const more = (list: readonly unknown[]) => list.length > 1 ? ` and ${list.length - 1} more` : "", last = changed[changed.length - 1];
  return [words.length && `Closed without a save: ${quoted(words[words.length - 1])}${more(words)}.`,
    changed.length && `Saved, but without what you changed in the passages here: ${quoted(last.wording)} in ${last.path}${more(changed)}.`].filter(Boolean).join(" ");
}

/** Says what happened to words that were not saved, with the way back. */
export function closedNotice(closed: ClosedTries, open: () => void): void {
  const text = createFragment();
  text.append(`${closedText(closed)} You can bring them back until Obsidian closes or the plugin starts again. `);
  const button = text.appendChild(createEl("button", { text: "Open again", attr: { type: "button" } })), notice = new Notice(text, 15_000);
  onePress(button);
  button.addEventListener("click", () => { notice.hide(); open(); });
}
