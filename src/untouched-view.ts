import { ItemView, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { Arrivals, onePress } from "./one-press";
import { showWords } from "./passage-words";
import { PlacePicker, placesOf } from "./place-picker";
import { Questions } from "./questions";
import { BAKED_FOLDER } from "./bake";
import { findUntouched, isTouched, KnownAnswers, movedPlace, nameOfPlace, noteNow, onlyJev, readPlace, type NoteNow, type Passage, type Place, type PlaceNote, type Source, type Touch, type Untouched, type UntouchedHost } from "./untouched";
import { withoutComments } from "./comments";
import type { PrivateNotes } from "./private-notes";
import { StillThere } from "./still-there";
import { ListedNotes } from "./went-private";
import { displayText } from "./markdown";

export const UNTOUCHED_VIEW = "qualitative-query-untouched";
/** The name of the tab and of the command. */
export const SEE_UNTOUCHED = "See what your questions leave out";

export interface UntouchedViewHost extends UntouchedHost {
  privacy: UntouchedHost["privacy"] & Pick<PrivateNotes, "now">;
  marks: UntouchedHost["marks"] & { readonly changes: number };
  /** The open tabs of this kind. They are told when a note, a choice or a score changed. */
  untouched: Set<UntouchedView>;
  /** Open the tab for trying with these words, which come from this note. */
  askAbout(words: string, path: string): void;
}

/** So long after the last change the tab looks whether its list is still the right one. */
const PAUSE_MS = 500;
/** So many notes, passages of a note, and reasons are drawn before a person asks for more. */
const PAGE = 50, REASONS = 5;
/** Words of an older version of a note are not shown: they can come from its private time. */
const NOT_THERE = "These words are not in the note now. Select Look again.";
const said = (error: unknown): string => error instanceof Error ? error.message : String(error);
const count = (of: number, one = "passage"): string => `${of.toLocaleString()} ${one}${of === 1 ? "" : "s"}`;
/** What a list was made from. Two that are equal give the same list. */
interface Basis { blocks: unknown; rest: string }

/**
 * A tab with the passages of a note, a folder or a tag that no question ever touched.
 *
 * To count means to ask all questions, so it happens when a person asks for it and not after each letter that somebody
 * types. The list stands still. When something changed that can change it, a line says so. One thing does not wait: the
 * words of a note that became private go at once.
 *
 * The list holds words of the notes as they were at the count. They stay as private as the note was then, or as it is
 * now, whichever is stricter. And each time before words are shown that were not on the screen yet, or asked about,
 * the note must still have them (`StillThere`).
 */
export class UntouchedView extends ItemView {
  private place?: Place;
  private found?: Untouched;
  private readonly known = new KnownAnswers();
  private basis?: Basis;
  private listed!: ListedNotes;
  private there!: StillThere<NoteNow>;
  /** Passages whose words are on the screen, or were. They stay when the note changes: the person has read them. */
  private seen = new WeakSet<Passage>();
  /** Why the words of a note are hidden, for each note that was asked about. */
  private readonly secrets = new Map<TFile, string | undefined>();
  /** The folds that the person opened, and how much of a long list is drawn. */
  private readonly unfolded = new Set<string>();
  private readonly drawn = new Map<string, number>();
  private readonly closing = new AbortController();
  private running?: AbortController;
  private timer?: number;
  private asleep = false;
  private behind = false;
  private pickButton!: HTMLButtonElement;
  private widerButton!: HTMLButtonElement;
  private lookButton!: HTMLButtonElement;
  private stopButton!: HTMLButtonElement;
  private status!: HTMLElement;
  private list!: HTMLElement;
  private moves!: Arrivals;

  constructor(leaf: WorkspaceLeaf, private readonly host: UntouchedViewHost) { super(leaf); }

  getViewType(): string { return UNTOUCHED_VIEW; }
  getDisplayText(): string { return "What questions leave out"; }
  getIcon(): string { return "scan-search"; }

  getState(): Record<string, unknown> { return { ...super.getState(), place: this.place }; }
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const place = readPlace((state as Record<string, unknown> | null)?.place);
    if (place) void this.lookAt(place);
    await super.setState(state, result);
  }

  onOpen(): Promise<void> {
    const { contentEl: el, host, app } = this;
    host.untouched.add(this);
    el.empty();
    el.addClass("qq-untouched");
    const button = (parent: HTMLElement, action: string, text: string, press: () => void) => {
      const made = parent.createEl("button", { text, attr: { type: "button", "data-qq-action": action } });
      this.registerDomEvent(made, "click", press);
      return made;
    };
    const top = el.createDiv({ cls: "qq-untouched-top" });
    this.pickButton = button(top, "pick-place", "Choose a folder, a tag or a note", () => this.pick());
    this.pickButton.addClass("qq-pair-pick");
    this.widerButton = button(top, "wider-place", "", () => { const wider = this.wider(); if (wider) void this.lookAt(wider); });
    const now = el.createDiv({ cls: "qq-pair-now" });
    this.status = now.createEl("p", { cls: "qq-status qq-pair-status", attr: { role: "status" } });
    this.stopButton = button(now, "stop-look", "Stop", () => { this.running?.abort(); });
    this.lookButton = button(now, "look-again", "Look again", () => { void this.look(); });
    this.list = el.createDiv({ cls: "qq-pair-list" });
    this.moves = new Arrivals(el, this.list);
    this.register(onePress(top)); this.register(onePress(now));
    this.register(onePress(this.list, { untimely: (_event, control) => this.moves.justCame(control) }));
    this.listed = new ListedNotes(app, host.privacy, host.texts, () => this.hide());
    this.there = new StillThere(app, file => noteNow(host, file));
    this.register(() => { this.listed.stop(); this.there.stop(); });
    this.registerEvent(app.vault.on("rename", (file, from) => { if (this.place) { this.place = movedPlace(this.place, from, file.path); this.keepLayout(); this.describe(); } }));
    this.sleepWhenHidden();
    this.describe();
    if (!this.place) this.say("Choose a place. You see which of its passages no question ever touched. Nothing goes to Jev, and nothing is written.");
    return Promise.resolve();
  }
  onClose(): Promise<void> {
    this.host.untouched.delete(this);
    this.closing.abort(); this.running?.abort(); window.clearTimeout(this.timer);
    return Promise.resolve();
  }
  private keepLayout(): void { void this.app.workspace.requestSaveLayout(); }
  /** Nobody reads a tab behind another one, so it does no work there. */
  private sleepWhenHidden(): void {
    if (typeof ResizeObserver !== "function") return;
    const { contentEl: el } = this, size = new ResizeObserver(() => {
      const was = this.asleep;
      this.asleep = el.clientWidth === 0 || el.clientHeight === 0;
      if (was && !this.asleep && this.behind) this.outdated();
    });
    size.observe(el);
    this.register(() => size.disconnect());
  }

  /** Look at this place from now on. */
  async lookAt(place: Place): Promise<void> {
    if (JSON.stringify(place) !== JSON.stringify(this.place)) { this.unfolded.clear(); this.drawn.clear(); this.found = undefined; this.list.empty(); }
    this.place = place;
    this.keepLayout();
    // One note is what the person wants to read. Of many, first the names.
    if ("note" in place) this.unfolded.add(place.note);
    await this.look();
  }
  pick(): void { new PlacePicker(this.app, placesOf(this.app, path => !this.host.index.excludes(path)), place => { void this.lookAt(place); }).open(); }
  /** The folder around the place. */
  private wider(): Place | undefined {
    const { place } = this;
    if (!place || "tag" in place) return undefined;
    const path = "note" in place ? place.note : place.folder;
    return path ? { folder: path.slice(0, Math.max(0, path.lastIndexOf("/"))) } : undefined;
  }

  private async look(): Promise<void> {
    const { place } = this;
    if (!place || this.closing.signal.aborted) return;
    this.running?.abort(); window.clearTimeout(this.timer);
    const run = this.running = new AbortController(), { signal } = run, ended = () => this.running !== run || this.closing.signal.aborted;
    this.behind = false;
    this.describe(); this.say("Asking your questions…");
    try {
      const basis = await this.basisNow();
      const found = await findUntouched(this.host, place, signal, (asked, of) => { if (!ended() && of) this.say(`Asking your questions: ${asked.toLocaleString()} of ${of.toLocaleString()}.`); }, this.known);
      const secrets = await this.learn(found, true);
      const shown = [...found.sources, ...found.unasked, ...found.notes.filter(({ path }) => this.unfolded.has(path))].flatMap(({ file }) => file ?? []);
      await this.there.look(shown);
      if (ended()) return;
      signal.throwIfAborted();
      this.found = found; this.basis = basis; this.there.keep(shown);
      this.secrets.clear(); for (const [file, why] of secrets) this.secrets.set(file, why);
      this.running = undefined;
      this.draw(); this.describe(); this.say(this.summary(found));
      this.outdated();
    } catch (error) {
      if (ended()) return;
      this.running = undefined; this.describe();
      this.say(`${signal.aborted ? "Stopped." : said(error)}${this.found ? " This list is from before." : signal.aborted ? " Nothing was counted. Select Look again to begin anew." : ""}`);
    }
  }

  /** What the list is made from, without asking a question. */
  private async basisNow(): Promise<Basis> {
    const { host, app } = this, { blocks } = host.index, all = await new Questions(host).everywhere(), questions = [all.questions.map(({ asked }) => [asked.path, asked.text]), all.unread.map(({ file, why }) => [file.path, why])];
    const saved = app.vault.getMarkdownFiles().filter(({ path }) => path.startsWith(`${BAKED_FOLDER}/`)).map(({ path, stat }) => [path, stat.mtime]);
    const { apiKey, ...settings } = host.settings;
    return { blocks, rest: JSON.stringify([questions, saved, settings, Boolean(apiKey), host.checks.answers.size, host.marks.changes]) };
  }
  /** A note, a choice, a score, a mark or a setting changed. */
  outdated(): void {
    window.clearTimeout(this.timer);
    if (this.closing.signal.aborted || this.running || !this.found) return;
    this.behind = true;
    if (!this.asleep) this.timer = window.setTimeout(() => { void this.compare().catch(() => undefined); }, PAUSE_MS);
  }
  private async compare(): Promise<void> {
    const { found, basis } = this, now = await this.basisNow();
    if (this.closing.signal.aborted || this.running || this.found !== found || !found) return;
    this.behind = false;
    const same = now.blocks === basis?.blocks && now.rest === basis?.rest;
    this.say(same ? this.summary(found) : "Your notes or your questions changed. This list is from before. Select Look again.");
  }

  /** Ask about each note of which something is on the screen: whether it is private. */
  private async learn({ notes, sources, unasked }: Untouched, anew = false): Promise<Map<TFile, string | undefined>> {
    const wanted = new Set([...notes.filter(({ path }) => this.unfolded.has(path)), ...sources, ...unasked].flatMap(({ file }) => file ?? []));
    // A question that was private when it was read stays so in this list.
    const before = anew ? new Map([...sources, ...unasked].flatMap(({ file, secret }): Array<[TFile, string]> => secret === undefined ? [] : [[file, secret]])) : this.secrets;
    const rows = await this.listed.ask([...wanted].map((file): { file: TFile; secret?: string } => ({ file, secret: before.get(file) })));
    return new Map(rows.map(({ file, secret }) => [file, secret]));
  }
  private hide(): void {
    const rows = this.listed.hide([...this.secrets].map(([file, secret]) => ({ file, secret })));
    if (rows.every(({ file, secret }) => this.secrets.get(file) === secret)) return;
    for (const { file, secret } of rows) this.secrets.set(file, secret);
    this.draw();
  }
  /** Undefined: its words can be shown. A note that nobody asked about counts as private. */
  private secretOf(file: TFile | undefined): string | undefined { return !file ? "the note is not there now" : this.secrets.has(file) ? this.secrets.get(file) : "nobody looked at it yet"; }

  private say(text: string): void { if (this.status.textContent !== text) this.status.setText(text); }
  private summary({ notes, questions, unasked }: Untouched): string {
    const all = notes.flatMap(({ passages }) => passages), left = all.filter(passage => !isTouched(passage)).length, jev = all.filter(onlyJev).length;
    if (!all.length) return "This place has no passage that questions search.";
    const asked = questions || unasked.length ? "" : "You have no saved question yet. ";
    return `${asked}No question touched ${left === all.length ? "any of the" : `${left.toLocaleString()} of the`} ${count(all.length)} in ${count(notes.length, "note")}.${jev ? ` ${jev.toLocaleString()} of them ${jev === 1 ? "was" : "were"} judged by Jev, and no question shows ${jev === 1 ? "it" : "them"}.` : ""}`;
  }
  private describe(): void {
    const { place, running } = this, wider = this.wider();
    if (place) this.pickButton.setText(nameOfPlace(place));
    this.pickButton.setAttribute("aria-label", place ? `Place: ${nameOfPlace(place)}. Choose another one` : "Choose a folder, a tag or a note");
    this.widerButton.hidden = !wider;
    if (wider) this.widerButton.setText(`Look in ${"folder" in wider && wider.folder ? `the folder “${wider.folder.split("/").pop()!}”` : "the whole vault"}`);
    const focused = this.stopButton.ownerDocument.activeElement;
    this.stopButton.hidden = !running; this.lookButton.hidden = Boolean(running) || !place;
    if (running && focused === this.lookButton) this.stopButton.focus({ preventScroll: true }); else if (!running && focused === this.stopButton) this.lookButton.focus({ preventScroll: true });
  }

  private draw(): void {
    const { list, contentEl: el, found } = this;
    if (!found) return;
    const top = el.scrollTop, name = (at: Element) => `${at.closest<HTMLElement>("[data-qq-row]")?.dataset.qqRow ?? at.closest<HTMLElement>("[data-qq-fold]")?.dataset.qqFold ?? ""} ${(at as HTMLElement).dataset.qqAction ?? at.tagName}`;
    const { activeElement } = list.ownerDocument, focused = activeElement && list.contains(activeElement) ? name(activeElement) : undefined;
    this.moves.during(() => {
      list.empty();
      list.createEl("p", { cls: "qq-status", text: "A question touches a passage when it shows it now. You touch it when you save it, include it, take it out or mark it as read. The plugin does not know what you read without a question, and this list does not say what a passage is worth." });
      for (const remark of found.remarks) list.createEl("p", { cls: "qq-status", text: remark });
      if (found.unasked.length) this.unasked(list, found);
      const notes = list.createDiv(), many = this.drawn.get("") ?? PAGE;
      for (const note of found.notes.slice(0, many)) this.note(notes, note, found);
      if (found.notes.length > many) this.more(list, "", found.notes.length - many, "note");
      el.scrollTop = top;
    });
    if (focused === undefined) return;
    const same = Array.from(list.querySelectorAll<HTMLElement>("button, summary, a")).find(at => name(at) === focused);
    (same ?? this.lookButton).focus({ preventScroll: true });
  }
  private more(parent: HTMLElement, name: string, left: number, one: string): void {
    const button = parent.createEl("button", { text: `Show ${count(Math.min(PAGE, left), one)} more`, attr: { type: "button", "data-qq-action": `more ${name}` } });
    button.addEventListener("click", () => { this.drawn.set(name, (this.drawn.get(name) ?? PAGE) + PAGE); this.draw(); });
  }
  /** A fold whose content is drawn when it opens. */
  private fold(parent: HTMLElement, name: string, title: string, fill: (body: HTMLElement) => void, cls = "qq-pair-group"): HTMLElement {
    const el = parent.createEl("details", { cls }), body = createDiv(), draw = () => { body.empty(); if (el.open) fill(body); };
    el.dataset.qqFold = name;
    const summary = el.createEl("summary", { text: title });
    el.append(body);
    if (this.unfolded.has(name)) { el.open = true; draw(); }
    el.addEventListener("toggle", () => {
      if (el.open === this.unfolded.has(name)) return;
      if (el.open) this.unfolded.add(name); else this.unfolded.delete(name);
      draw();
    });
    return summary;
  }
  private unasked(parent: HTMLElement, { unasked }: Untouched): void {
    this.fold(parent, "unasked", `${count(unasked.length, "question")} could not be asked, so what ${unasked.length === 1 ? "it shows" : "they show"} is not counted`, body => {
      for (const { why, of, ...source } of unasked) {
        const row = body.createDiv({ cls: "qq-change" });
        this.source(row, source, "", "");
        // The reason can name what stands in the question.
        if (this.secretOf(source.file) === undefined && this.there.of(source.file)?.says(of)) row.createDiv({ cls: "qq-status", text: why });
      }
    });
  }

  private note(parent: HTMLElement, note: PlaceNote, found: Untouched): void {
    const { path, passages } = note, left = passages.filter(passage => !isTouched(passage)), summary = this.fold(parent, path, "", body => { void this.fillNote(body, note, found); }, "qq-pair-group qq-untouched-note");
    summary.createSpan({ cls: "qq-untouched-name", text: path });
    summary.createSpan({ cls: "qq-status", text: `${left.length.toLocaleString()} of ${passages.length.toLocaleString()} not touched` });
  }
  private async fillNote(body: HTMLElement, note: PlaceNote, found: Untouched): Promise<void> {
    const { path, file, passages, changed } = note;
    if (file && (!this.secrets.has(file) || !this.there.of(file))) {
      const secrets = await this.learn(found);
      await this.there.look([file]);
      if (this.found !== found || !body.isConnected) return;
      for (const [file, why] of secrets) this.secrets.set(file, why);
    }
    body.empty();
    if (changed) body.createEl("p", { cls: "qq-warning", text: "This note changed while your questions were asked, so this can be wrong. Look again for a new count." });
    const never = passages.filter(({ touches }) => !touches.length), jev = passages.filter(onlyJev), others = passages.filter(isTouched);
    this.rows(body, `${path}\n never`, never, note, found);
    if (jev.length) this.fold(body, `${path}\n jev`, `${count(jev.length)} that only Jev judged`, inner => this.whenRead(file, inner, () => { inner.createEl("p", { cls: "qq-status", text: "Jev judged these for a question, and no question shows them. So you did not see them there." }); this.rows(inner, `${path}\n jev`, jev, note, found); }));
    if (others.length) this.fold(body, `${path}\n touched`, `${count(others.length)} touched`, inner => this.whenRead(file, inner, () => this.rows(inner, `${path}\n touched`, others, note, found)));
  }
  /** A note can change just when a fold in it opens. */
  private whenRead(file: TFile | undefined, body: HTMLElement, fill: () => void): void {
    if (!file || this.there.of(file)) { fill(); return; }
    void this.there.look([file]).then(() => { if (body.isConnected) { body.empty(); fill(); } });
  }
  private rows(parent: HTMLElement, name: string, passages: readonly Passage[], note: PlaceNote, found: Untouched): void {
    const list = parent.createDiv({ attr: { role: "list" } }), many = this.drawn.get(name) ?? PAGE;
    for (const passage of passages.slice(0, many)) this.row(list, passage, note, found);
    if (passages.length > many) this.more(parent, name, passages.length - many, "passage");
  }
  /** Private when its words were read, or private now. */
  private secretIn({ file, secret }: PlaceNote): string | undefined { return secret ?? this.secretOf(file); }
  private has(file: TFile | undefined, { block }: Passage): boolean { return this.there.of(file)?.has(block) ?? false; }

  private row(parent: HTMLElement, passage: Passage, note: PlaceNote, { sources }: Untouched): void {
    const { path, file } = note, { block, touches, found, words } = passage, el = parent.createDiv({ cls: "qq-change", attr: { role: "listitem" } }), secret = this.secretIn(note), there = this.has(file, passage) || (secret === undefined && this.seen.has(passage));
    el.dataset.qqRow = block.id;
    const link = el.createDiv({ cls: "qq-change-path" }).createEl("a", { text: [...(secret === undefined && there ? block.headingPath.map(withoutComments) : []), `line ${block.lineStart.toLocaleString()}`].join(" › "), href: "#", attr: { "data-qq-action": "source" } });
    link.addEventListener("click", event => { event.preventDefault(); this.openNote(file?.path ?? path, block.lineStart - 1); });
    if (there || secret !== undefined) {
      if (secret === undefined) this.seen.add(passage);
      const above = secret === undefined ? withoutComments(displayText(block).slice(0, -block.text.length)).trim() : "";
      if (above) el.createDiv({ cls: "qq-status qq-untouched-above", text: above });
      showWords(el.createDiv(), { key: block.id, secret, words: () => this.has(file, passage) ? words : NOT_THERE }, this.unfolded);
    } else el.createDiv({ cls: "qq-status", text: NOT_THERE });
    for (const touch of touches.slice(0, REASONS)) this.reason(el, touch, sources[touch.by]);
    if (touches.length > REASONS) el.createDiv({ cls: "qq-status", text: `And ${touches.length - REASONS} more.` });
    if (!touches.length && found) el.createDiv({ cls: "qq-status", text: `${count(found, "question")} ${found === 1 ? "finds" : "find"} it and ${found === 1 ? "does" : "do"} not show it, because others come first.` });
    // To ask with the words puts them on the screen, so the person first says that they may be there.
    const acts = isTouched(passage) || (!there && secret === undefined) ? undefined : el.createDiv({ cls: "qq-change-acts" }), offer = () => { if (acts) acts.hidden = secret !== undefined && !this.unfolded.has(`secret ${block.id}`); };
    acts?.createEl("button", { text: "Ask about it", attr: { type: "button", "data-qq-action": "ask-about" } }).addEventListener("click", () => { void this.ask(passage, note); });
    // `showWords` has folds of its own, and they must stay open when the list is drawn again.
    for (const fold of Array.from(el.querySelectorAll<HTMLDetailsElement>("details"))) fold.addEventListener("toggle", () => { const { qqFold: name = "" } = fold.dataset; if (fold.open) this.unfolded.add(name); else this.unfolded.delete(name); offer(); });
    offer();
  }
  /** Ask with the words of a passage, when they may be used at this moment. */
  private async ask(passage: Passage, note: PlaceNote): Promise<void> {
    const { found } = this, { file, path } = note;
    const secret = file && await this.host.privacy.now(file);
    // Read last, so that nothing can happen between this look and the words that go.
    if (file) await this.there.look([file]);
    if (this.closing.signal.aborted || this.found !== found) return;
    const not = !this.has(file, passage) ? `These words are not in ${file?.path ?? path} now.` : this.secretIn(note) !== undefined && secret === undefined ? `${file!.path} was private in this list, and it is not private now.` : undefined;
    if (not) { this.say(`${not} Nothing was asked. Select Look again.`); return; }
    this.host.askAbout(passage.words, file!.path);
  }
  private reason(parent: HTMLElement, { how, place }: Touch, source: Source): void {
    const [before, after] = { shown: ["", ` shows it, in place ${place ?? 0}.`], near: ["", " shows it only as text near another passage."], included: ["You included it in ", "."], removed: ["You took it out of ", "."], read: ["You marked it as read in ", "."], saved: ["You saved it in ", "."], jev: ["Jev judged it for ", ", which does not show it."] }[how];
    this.source(parent, source, before, after);
  }
  /**
   * Names a question or a saved selection. The words of a private one, and its path, which often says the same, come when
   * a person asks. One that says something else by now goes by its path.
   */
  private source(parent: HTMLElement, { file, words }: Source, before: string, after: string): void {
    const line = parent.createDiv({ cls: "qq-status" }), secret = this.secretOf(file), link = (at: HTMLElement) => { const a = at.createEl("a", { text: words && this.there.of(file)?.says(words) ? `“${words}”` : file.path, href: "#", attr: { "data-qq-action": "open-question" } }); a.addEventListener("click", event => { event.preventDefault(); this.openNote(file.path); }); };
    if (secret === undefined) { line.append(before); link(line); line.append(after); return; }
    line.append(before, before ? "a private note" : "A private question", after, " ");
    const show = line.createEl("button", { cls: "qq-untouched-which", text: "Show which", attr: { type: "button", "data-qq-action": "show-which" } });
    show.addEventListener("click", () => { show.remove(); link(line); });
  }
  private openNote(path: string, line?: number): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) { this.say(`${path} is not there now.`); return; }
    void this.app.workspace.getLeaf("tab").openFile(file, line === undefined ? { state: { mode: "preview" } } : { eState: { line } });
  }
}
