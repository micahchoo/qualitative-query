import { Modal, type App, type TFile } from "obsidian";
import { onePress } from "./one-press";
import { compare, takeBack, write, type ActName, type Comparison, type Kind, type RefreshHost, type Row, type Written } from "./refresh";

const GROUPS: ReadonlyArray<{ kind: Kind; title: string; about?: string; folded?: true }> = [
  { kind: "comes", title: "Not in the note yet", about: "The question shows these now. They go after the last passage of the note, and after what you wrote under it." },
  { kind: "goes", title: "In the note, and not in the answer now" },
  { kind: "moved", title: "Moved to another place" },
  { kind: "reworded", title: "Reworded since you saved them" },
  { kind: "private", title: "In a note that is private now", about: "The saved note still shows these words. If you share it, they go with it." },
  { kind: "taken", title: "You took these out of the note", folded: true },
  { kind: "own", title: "In your own words", folded: true },
  { kind: "same", title: "The same", folded: true },
];
/** A longer passage is folded behind its beginning. */
const LONG = 280;
let ids = 0;
const count = (of: number, one: string, more = `${one}s`): string => `${of} ${of === 1 ? one : more}`;
const said = ({ added, out, other }: Written): string => `Written: ${[added && `${added} added`, out && `${out} taken out`, other && `${other} changed`].filter(Boolean).join(", ")}.`;

/** The last write in each saved note, until Obsidian closes, so that a person can take it back after the dialog is closed. */
const writes = new WeakMap<TFile, Written>();

/** What would change in a saved selection. Nothing is chosen at first, and nothing is written until the person selects Write. */
export class RefreshDialog extends Modal {
  private seen?: Comparison;
  private readonly chosen = new Map<string, ActName>();
  private readonly closing = new AbortController();
  private busy = false;
  private letGo?: () => void;
  private status!: HTMLElement;
  private list!: HTMLElement;
  private writeButton!: HTMLButtonElement;
  private easyButton!: HTMLButtonElement;
  private backButton!: HTMLButtonElement;
  private readonly boxes = new Map<string, HTMLInputElement[]>();

  constructor(app: App, private readonly host: RefreshHost, private readonly saved: TFile, private readonly openNote: (file: TFile) => void) { super(app); }

  onOpen(): void {
    const { contentEl: el } = this;
    this.letGo = onePress(this.containerEl);
    el.addClass("qq-refresh");
    el.createEl("h2", { text: "What would change" });
    el.createEl("p", { cls: "qq-status", text: `In ${this.saved.path}. Nothing is written until you select Write, and then only what you chose. Nothing goes to Jev.` });
    this.list = el.createDiv({ cls: "qq-refresh-list" });
    const foot = el.createDiv({ cls: "qq-refresh-foot" });
    this.status = foot.createEl("p", { attr: { role: "status" } });
    const row = foot.createDiv({ cls: "qq-send-actions" });
    const button = (text: string, press: () => void) => { const button = row.createEl("button", { text, attr: { type: "button" } }); button.addEventListener("click", () => { if (button.getAttribute("aria-disabled") !== "true") press(); }); return button; };
    this.writeButton = button("Write", () => { void this.write(); });
    this.writeButton.addClass("mod-cta");
    this.easyButton = button("", () => this.chooseEasy());
    this.backButton = button("Undo the last write", () => { void this.takeBack(); });
    button("Open the note", () => { this.close(); this.openNote(this.saved); });
    this.buttons();
    void this.work("Comparing with the question…", async () => { this.show(await this.look()); this.say(this.summary()); });
  }

  onClose(): void { this.closing.abort(); this.letGo?.(); this.contentEl.empty(); }

  private look(): Promise<Comparison> { return compare(this.host, this.saved, this.closing.signal); }
  private say(text: string): void { this.status.setText(text); }

  /** One thing at a time. What fails says so here, and what was chosen stays. */
  private async work(doing: string, then: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.say(doing); this.buttons();
    try { await then(); }
    catch (error) { if (!this.closing.signal.aborted) this.say(error instanceof Error ? error.message : String(error)); }
    finally { this.busy = false; if (!this.closing.signal.aborted) this.buttons(); }
  }

  private write(): Promise<void> {
    const { seen } = this, chosen = new Map(this.chosen);
    return this.work("Writing…", async () => {
      if (!seen || !chosen.size) return;
      const done = await write(this.host, this.saved, seen, chosen, this.closing.signal);
      if (!("file" in done)) { this.show(done); this.say("Your notes changed while you were choosing. Nothing was written. Look at the list again, then select Write."); return; }
      writes.set(this.saved, done);
      this.chosen.clear();
      if (this.closing.signal.aborted) return;
      this.say(said(done));
      this.show(await this.look());
      this.say(said(done));
    });
  }

  private takeBack(): Promise<void> {
    return this.work("Taking it back…", async () => {
      const last = writes.get(this.saved);
      if (!last) return;
      await takeBack(this.host, last);
      writes.delete(this.saved); this.chosen.clear();
      this.show(await this.look());
      this.say("The note is as it was before the last write.");
    });
  }

  private easy(): Row[] { return (this.seen?.rows ?? []).filter(({ acts }) => acts.some(({ easy }) => easy)); }
  private chooseEasy(): void {
    if (this.busy) return;
    for (const { key, acts } of this.easy()) if (!this.chosen.has(key)) this.chosen.set(key, acts.find(({ easy }) => easy)!.name);
    this.buttons();
    this.say(`${count(this.chosen.size, "change")} chosen.`);
  }

  private buttons(): void {
    const { size } = this.chosen, easy = this.easy(), last = writes.get(this.saved), off = (button: HTMLElement, is: boolean) => button.setAttribute("aria-disabled", String(is));
    this.writeButton.setText(size ? `Write ${count(size, "change")}` : "Write");
    off(this.writeButton, this.busy || !size);
    this.easyButton.setText(`Choose all ${easy.length} that come, go or moved`);
    this.easyButton.hidden = easy.length < 2;
    off(this.easyButton, this.busy || easy.every(({ key }) => this.chosen.has(key)));
    this.backButton.hidden = !last;
    off(this.backButton, this.busy);
    for (const [key, boxes] of this.boxes) for (const box of boxes) { box.checked = this.chosen.get(key) === box.value; box.disabled = this.busy; }
  }

  private summary(): string {
    const { rows } = this.seen!, of = (...kinds: Kind[]) => rows.filter(({ kind }) => kinds.includes(kind)).length;
    const parts = [[of("comes"), "to add"], [of("goes"), "not in the answer now"], [of("moved"), "moved"], [of("reworded"), "reworded"], [of("private"), "private now"]].flatMap(([many, text]) => many ? [`${many} ${text}`] : []);
    return parts.length ? `${parts.join(", ")}. ${of("same")} the same.` : `Nothing would change. ${count(of("same"), "passage is", "passages are")} the same.`;
  }

  private show(seen: Comparison): void {
    // A choice was made about what the row said then. If it says something else now, the person chooses again.
    const signs = new Map(this.seen?.rows.map(({ key, sign }) => [key, sign]));
    for (const [key, name] of [...this.chosen]) if (!seen.rows.some(row => row.key === key && row.sign === signs.get(key) && row.acts.some(act => act.name === name))) this.chosen.delete(key);
    this.seen = seen;
    const { list } = this, top = list.scrollTop, open = new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>("details[open]")).map(({ dataset }) => dataset.qqFold));
    list.empty(); this.boxes.clear();
    for (const note of seen.notes) list.createEl("p", { cls: "qq-warning", text: note });
    for (const { kind, title, about, folded } of GROUPS) {
      const rows = seen.rows.filter(row => row.kind === kind);
      if (!rows.length) continue;
      const head = `${title} (${rows.length})`, el = list.createEl(folded ? "details" : "section", { cls: "qq-refresh-group" });
      if (folded) { el.createEl("summary", { text: head }); el.dataset.qqFold = kind; el.toggleAttribute("open", open.has(kind)); } else el.createEl("h3", { text: head });
      if (about) el.createEl("p", { cls: "qq-status", text: about });
      for (const row of rows) this.row(el, row, open);
    }
    list.scrollTop = top;
    this.buttons();
  }

  private row(parent: HTMLElement, { key, path, about, acts, secret, words }: Row, open: ReadonlySet<string | undefined>): void {
    const el = parent.createDiv({ cls: "qq-change" }), id = `qq-change-${++ids}`;
    el.dataset.qqRow = key;
    el.createDiv({ cls: "qq-change-path", text: path });
    const what = el.createDiv({ attr: { id } });
    if (secret !== undefined) {
      // On the screen only when the person asks: somebody else can be looking at it.
      what.createDiv({ cls: "qq-warning", text: `This note is private: ${secret}. Its words are not shown here.` });
      if (words) this.fold(what, `secret ${key}`, "Show its words", words, open);
    } else if (words) {
      const text = words();
      if (text.length <= LONG) what.createDiv({ cls: "qq-change-words", text });
      else this.fold(what, key, `${text.slice(0, LONG).replace(/[\ud800-\udbff]$/, "").replace(/\s+/g, " ").trimEnd()}…`, () => text, open);
    }
    for (const line of about) el.createDiv({ cls: "qq-status", text: line });
    const boxes: HTMLInputElement[] = [], row = el.createDiv({ cls: "qq-change-acts" });
    for (const act of acts) {
      const label = row.createEl("label"), box = label.createEl("input", { attr: { type: "checkbox", value: act.name, "aria-describedby": id } });
      label.createSpan({ text: act.text });
      // One passage, one change: the second choice replaces the first.
      box.addEventListener("change", () => { if (box.checked) this.chosen.set(key, act.name); else this.chosen.delete(key); this.buttons(); });
      boxes.push(box);
    }
    if (!acts.length) row.remove();
    this.boxes.set(key, boxes);
  }

  private fold(parent: HTMLElement, name: string, title: string, words: () => string, open: ReadonlySet<string | undefined>): void {
    const fold = parent.createEl("details"), fill = () => { fold.querySelector(".qq-change-words")?.remove(); if (fold.open) fold.createDiv({ cls: "qq-change-words", text: words() }); };
    fold.createEl("summary", { text: title });
    fold.dataset.qqFold = name;
    fold.addEventListener("toggle", fill);
    if (open.has(name)) { fold.open = true; fill(); }
  }
}
