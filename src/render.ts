import { Component, MarkdownRenderer, setIcon, TFile, type App } from "obsidian";
import { claimsNothing, isAgainst, overview, verdict, whyFound } from "./against";
import { displayText } from "./markdown";
import { refKey, type MissingInclusion, type RemovedPassage, type Review } from "./manual-selection";
import type { Expansion, ShownPassage } from "./selection";
import { MAX_CONTEXT_CHARS } from "./limits";
import { askedKey } from "./scope";
import { passages, SendRequest, type Sending } from "./send-request";
import { ScopeLine, type Place } from "./scope-line";
import type { AnswerNow, Novelty } from "./news";
import { NewsLine, NOVELTIES, type Reading } from "./news-line";
import { Arrivals, near, onePress, type Spot } from "./one-press";
import { SHOWS_NOTE } from "./selected-words";
import type { Block, Judgement, Offer, QueryResult, QuerySpec } from "./types";

/** Only the fence language changes; authored source content remains intact. */
export function inertQueryBlocks(text: string): string {
  return text.replace(/^( {0,3})(`{3,}|~{3,})(?:qualitative-query|qq)[ \t]*$/gm, "$1$2text");
}

/**
 * What a reader can do to the Selection. `key` is the lasting name of a shown passage
 * (`refKey`), so an action still finds it when lines moved before its turn came.
 */
export interface PanelActions {
  /** Send the first `passages` of this offer to Jev, once. False when nothing was sent. */
  check(offer: Offer, passages: number): boolean;
  /** End the check. What is on its way cannot be called back. */
  stop(): void;
  /** Look in the whole vault, or only where the note says. Nothing is written. */
  look(wide: boolean): void;
  /** Read again the notes that could not be read. */
  readAgain(): void;
  /** Mark the note of a passage, so that none of it goes to Jev from now on. */
  keepPrivate(path: string): void;
  /** The reader has read this answer. Kept on this device. */
  markRead(answer: AnswerNow): void;
  undoRead(): void;
  include(judgement: Judgement): void;
  undoInclusion(judgement: Judgement): void;
  forgetInclusion(missing: MissingInclusion): void;
  remove(key: string): void;
  putBack(passage: RemovedPassage): void;
  move(key: string, by: -1 | 1): void;
  automaticOrder(): void;
  save(): void;
  /** Show what would change in this saved selection. Nothing is written. */
  compareSaved(saved: TFile): void;
  /** Ask again after an update failed. */
  retry(): void;
  /** Try other words for this question, beside its note. */
  tryWords(): void;
  /** Look for what argues against the answer that the person expects. */
  against(): void;
  /** Put this question beside another one. */
  beside(): void;
  /** In a tried question: a try with nothing of the note that this one began with. */
  startEmpty(): void;
}
export interface PanelContent {
  spec: QuerySpec;
  review: Review;
  shown: ShownPassage[];
  /** False when there is only an error to show, and nothing to choose. */
  settled: boolean;
  /** Notes that could not be read, so the answer does not cover them. */
  unreadable: readonly string[];
  sending: Sending;
  /** Where the question looks. Absent when it says nothing about that. */
  place?: Place;
  /** What came, changed or went since the reader marked the answer. Absent when there is no answer. */
  reading?: Reading;
  /** Notes in which passages of this question were saved, newest first. */
  saved?: readonly TFile[];
  /** The passage just removed, and the one it stood behind, for a way back where the reader acted. */
  undo?: { passage: RemovedPassage; key: string; after?: string };
}

const BELOW_PAGE = 25;
const SAVED_NAMED = 3;
/** A person on the way to Stop needs about this long to see that it went away. */
const GONE_MS = 600;
/** How long presses on one spot keep moving the passage they started with. */
const MOVING_MS = 2000;
const NOTHING_FOUND = "No matching passages found. Try a broader question.";
/** Block IDs are not drawn, so adding one is no reason to draw a passage again. */
const drawn = (block: Block): string => displayText(block).replace(/[ \t]*\^[A-Za-z0-9-]+[ \t]*$/gm, "").trimEnd();
/** One line of a passage, for a list where its full text would be too much. */
function excerpt(block: Block): string {
  const line = drawn(block).replace(/^\s*(?:[-*+>]|\d+[.)])\s+/gm, "").replace(/\s+/g, " ").trim();
  return line.length > 140 ? `${line.slice(0, 139).trimEnd()}…` : line;
}

/** A folded list of passages that match and are not in the selection. It is drawn when the reader opens it. */
interface Folded { el: HTMLDetailsElement; summary: HTMLElement; about: HTMLElement; list: HTMLElement; more: HTMLElement; rows: Row[]; count: number; busy: boolean; readonly from: (content: PanelContent) => Judgement[] }
interface Row {
  key: string;
  signature: string;
  el: HTMLElement;
  owner: Component;
  judgement: Judgement;
  /** Facts that change while the passage does not: its position, its lines, its neighbours. */
  refresh(judgement: Judgement, position: number, count: number): void;
  /** What came or changed since the reader marked the answer: in this passage, or in text that is drawn with it. `next`: another one follows. */
  tell(own: Novelty | undefined, near: Novelty | undefined, next: boolean): void;
  news: boolean;
  /** No other try finds this passage. */
  only(yes: boolean): void;
}

/**
 * The passages of one Question on screen, for as long as its view lives.
 *
 * A passage already drawn is kept and moved, never drawn again. That is what holds the
 * reader's focus, scroll position and open nearby text while results refresh under them;
 * until 0.4.0 every refresh emptied the view first, and all three were lost.
 */
export class ResultPanel extends Component {
  private readonly progressEl: HTMLElement;
  private readonly progressText: HTMLElement;
  /** What the view itself is doing, when that is worth saying. */
  private doing: string | null = "Finding passages…";
  private ticking?: number;
  private readonly stopButton: HTMLElement;
  private readonly sendRequest: SendRequest;
  private readonly scopeLine: ScopeLine;
  private readonly newsLine: NewsLine;
  private readonly unreadableEl: HTMLElement;
  private readonly unreadableText: HTMLElement;
  private readonly liveEl: HTMLElement;
  private readonly staleEl: HTMLElement;
  private readonly staleText: HTMLElement;
  private readonly toolsEl: HTMLElement;
  private readonly saveButton: HTMLElement;
  private readonly saveStatus: HTMLElement;
  private readonly savedEl: HTMLElement;
  private savedDrawn = "";
  /** What a person can do with the question itself. */
  private readonly more: HTMLElement;
  private readonly againstButton: HTMLElement;
  private readonly detailsEl: HTMLDetailsElement;
  private readonly detailsSummary: HTMLElement;
  private readonly factsEl: HTMLElement;
  private readonly below: Folded;
  private readonly kept: Folded;
  private readonly noticesEl: HTMLElement;
  private readonly orderEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly removedEl: HTMLDetailsElement;
  private readonly removedSummary: HTMLElement;
  private readonly removedList: HTMLElement;
  private rows: Row[] = [];
  private undoEl?: HTMLElement;
  private undo?: Component;
  private readonly arrivals: Arrivals;
  /** Where Stop was when the check ended. For a moment nothing there takes a press. */
  private stopWas?: { box: DOMRect; at: number };
  private moving?: Spot & { action: string; key: string; by: -1 | 1 };
  private content?: PanelContent;
  private notices?: Component;
  private removed?: Component;
  private closed = false;

  /** `older` is there when the question is only tried: the words that this answers, when other words are typed now. */
  constructor(private readonly app: App, private readonly container: HTMLElement, private readonly expand: Expansion, private readonly actions: PanelActions, private readonly olderNow?: (spec?: QuerySpec) => string | undefined) {
    super();
    container.empty();
    container.addClass("qq-view");
    container.tabIndex = -1;
    this.liveEl = container.createDiv({ cls: "qq-live", attr: { role: "status" } });
    // Stop comes first in the view and first in its row: nothing above it or before it can move it.
    this.progressEl = container.createDiv({ cls: "qq-status qq-progress" });
    this.stopButton = this.button(this, this.progressEl, "stop", "Stop", () => actions.stop());
    this.progressText = this.progressEl.createSpan({ text: this.doing ?? "" });
    this.stopButton.hidden = true;
    this.staleEl = container.createDiv({ cls: "qq-stale" });
    this.staleText = this.staleEl.createSpan({ cls: "qq-error" });
    this.button(this, this.staleEl, "retry", "Try again", () => actions.retry());
    this.unreadableEl = container.createDiv({ cls: "qq-unreadable" });
    this.unreadableText = this.unreadableEl.createSpan();
    this.button(this, this.unreadableEl, "read-again", "Read again", () => actions.readAgain());
    this.scopeLine = new ScopeLine(container, (parent, action, text, press) => this.button(this, parent, action, text, press), wide => actions.look(wide));
    this.sendRequest = new SendRequest(this, container, (parent, action, text, press) => this.button(this, parent, action, text, press), (offer, passages) => actions.check(offer, passages),
      olderNow && "The scores of a check stay on this device, also if you never save this question. They are numbers, without your words.", olderNow && (() => actions.startEmpty()));
    this.newsLine = new NewsLine(container, (parent, action, text, press) => this.button(this, parent, action, text, press), { mark: answer => actions.markRead(answer), undo: () => actions.undoRead(), first: () => this.toNews(-1) });
    this.toolsEl = container.createDiv({ cls: "qq-bake-actions" });
    this.saveButton = this.button(this, this.toolsEl, "save", "Save passages", () => { if (this.saveButton.getAttribute("aria-disabled") !== "true") actions.save(); });
    this.toolsEl.createEl("small", { text: " Makes a note that links to these passages. Adds block IDs to their notes." });
    this.saveStatus = this.toolsEl.createEl("small", { attr: { role: "status" } });
    this.savedEl = container.createDiv({ cls: "qq-saved" });
    this.savedEl.hidden = true;
    this.more = container.createDiv({ cls: "qq-other-words" });
    this.more.hidden = true;
    this.button(this, this.more, "try-words", "Try other words", () => actions.tryWords()).hidden = olderNow !== undefined;
    this.againstButton = this.button(this, this.more, "against", "Find what argues against your answer", () => actions.against());
    this.button(this, this.more, "beside", "Put beside another question", () => actions.beside());
    this.detailsEl = container.createEl("details", { cls: "qq-details" });
    this.detailsEl.open = !olderNow && !container.ownerDocument.body.classList.contains("is-phone");
    this.detailsSummary = this.detailsEl.createEl("summary", { cls: "qq-status" });
    this.factsEl = this.detailsEl.createDiv();
    this.below = this.folded(({ review }) => review.result.belowThreshold ?? []);
    this.below.about.setText("Highest scores first. These passages are not included when you save the selection.");
    this.kept = this.folded(({ review: { result: { beyondLimit = [] } }, shown }) => {
      const here = new Set(shown.map(({ judgement }) => judgement.candidate.id));
      return beyondLimit.filter(judgement => judgement.kept && !judgement.removed && !here.has(judgement.candidate.id));
    });
    this.noticesEl = container.createDiv();
    this.orderEl = container.createDiv({ cls: "qq-status qq-order" });
    this.orderEl.createSpan({ text: "You set this order. New matches go last. " });
    this.button(this, this.orderEl, "automatic-order", "Use automatic order", () => actions.automaticOrder());
    this.listEl = container.createDiv({ attr: { role: "list" } });
    this.removedEl = container.createEl("details", { cls: "qq-removed", attr: { open: "" } });
    this.removedSummary = this.removedEl.createEl("summary");
    this.removedEl.createEl("p", { cls: "qq-status", text: "Not shown above and not saved. This question remembers your choice." });
    this.removedList = this.removedEl.createDiv({ attr: { role: "list" } });
    for (const el of [this.staleEl, this.unreadableEl, this.toolsEl, this.detailsEl, this.below.el, this.kept.el, this.orderEl, this.removedEl]) el.hidden = true;
    this.arrivals = new Arrivals(container);
    this.register(onePress(container, { untimely: (event, control) => this.untimely(event, control), paced: control => control.dataset.qqAction?.startsWith("Move ") ?? false }));
    // A picture that arrives, or nearby text, moves the passages under it without a word to anyone.
    if (typeof ResizeObserver === "function") {
      const sizes = new ResizeObserver(() => this.arrivals.resized());
      sizes.observe(container);
      this.register(() => sizes.disconnect());
    }
  }

  onunload(): void { this.closed = true; window.clearInterval(this.ticking); this.container.empty(); }

  /** What the view is waiting for, or null. The passages under it do not move. */
  progress(text: string | null): void { this.doing = text; this.holding(undefined, () => this.drawProgress()); }

  /** A check started, went on or ended, while the passages on screen did not change. */
  sending(sending: Sending, place?: Place): void {
    if (!this.content || this.closed) return;
    this.content = { ...this.content, sending, place };
    this.holding(undefined, () => this.drawSending());
  }

  private drawSending(): void {
    const { review: { result }, sending, settled, place } = this.content!;
    this.scopeLine.show(place, result.scope);
    this.sendRequest.show(settled ? result.offer : undefined, sending, result.stats, settled ? result.closed : undefined);
    this.drawProgress();
  }

  private drawProgress(): void {
    if (this.closed) return;
    const { report, underWay } = this.content?.sending ?? { underWay: 0 }, running = report?.over === false;
    if (!running && !this.stopButton.hidden) this.stopWas = { box: this.stopButton.getBoundingClientRect(), at: performance.now() };
    this.stopButton.hidden = !running;
    this.progressText.setText(running ? `Jev is checking passages: ${report.answered.toLocaleString()}/${report.total.toLocaleString()} · ${Math.floor((Date.now() - report.startedAt) / 1000)}s`
      : underWay ? `Jev has ${passages(underWay)} and has not answered yet. That cannot be called back. An answer that comes later is still used.` : this.doing ?? "");
    this.progressEl.hidden = !this.progressText.textContent;
    if (running === (this.ticking !== undefined)) return;
    window.clearInterval(this.ticking);
    this.ticking = running ? window.setInterval(() => this.drawProgress(), 1000) : undefined;
  }

  saving(busy: boolean, status?: string, label = "Save passages"): void {
    this.saveButton.setAttribute("aria-disabled", String(busy));
    this.saveButton.setText(label);
    if (status !== undefined) this.saveStatus.setText(status && ` ${status}`);
  }

  /** The passages shown are from before an update that failed, for this reason. Null when they are current. */
  stale(reason: string | null): void {
    this.holding(undefined, () => { this.staleText.setText(reason === null ? "" : `Not updated. ${reason} `); this.staleEl.hidden = reason === null; });
  }

  /** The passages answer these words, and other words are typed now. They can be read, and not used. */
  older(words: string | undefined): void {
    this.container.toggleClass("qq-older", words !== undefined);
    this.container.toggleAttribute("inert", words !== undefined);
  }

  /** The passages, by block ID, that no other try finds. Undefined while that is not known. */
  onlyHere(ids: ReadonlySet<string> | undefined): void { for (const row of this.rows) row.only(ids?.has(row.judgement.candidate.id) ?? false); }

  announce(text: string): void { this.liveEl.setText(text); }

  /** Show a finished or partial result. Resolves once it is on screen; false when the view closed first. */
  async show(content: PanelContent, touched?: string): Promise<boolean> {
    const { review, shown, settled } = content, { result } = review;
    const rows = await this.build(this.rows, result.status === "ready" ? shown : [], content, false);
    const below = rows && await this.build(this.below.rows, this.page(this.below, content), content, true);
    const kept = below && await this.build(this.kept.rows, this.page(this.kept, content), content, true);
    if (!rows || !below || !kept) return false;
    const against = isAgainst(content.spec.criteria);
    const anew = this.olderNow !== undefined && (!this.content || askedKey(this.content.spec) !== askedKey(content.spec));
    this.content = content;
    this.holding(touched, () => {
      // What was said last was about the other question.
      if (anew) this.liveEl.setText("");
      this.toolsEl.hidden = !settled || !rows.length || this.olderNow !== undefined;
      this.more.hidden = !settled;
      this.againstButton.hidden = against;
      this.older(this.olderNow?.(content.spec));
      this.drawSending();
      this.drawSaved(settled ? content.saved ?? [] : []);
      this.drawUnreadable(content.unreadable);
      this.drawFacts(result, shown.length, content.sending);
      const rejected = this.unfold(this.below, below, content), hidden = this.unfold(this.kept, kept, content), marked = result.stats?.private ?? 0, held = result.stats?.held ?? 0, all = marked + held;
      this.below.summary.setText(`${rejected} ${rejected === 1 ? "passage" : "passages"} below minimum score`);
      this.kept.el.hidden = !all;
      this.kept.summary.setText(`${all === 1 ? "1 matching passage does" : `${all.toLocaleString()} matching passages do`} not go to Jev: ${[marked && `${marked.toLocaleString()} private`, held && `${held.toLocaleString()} held back`].filter(Boolean).join(", ")}`);
      this.kept.about.setText(`Jev did not compare ${all === 1 ? "it" : "them"} with the others, so ${all === 1 ? "its" : "their"} place says nothing about how well ${all === 1 ? "it answers" : "they answer"} the question. ${!hidden ? `${all === 1 ? "It is" : "They are"} in the selection below, or you removed ${all === 1 ? "it" : "them"}.` : `${hidden < all ? `${(all - hidden).toLocaleString()} ${all - hidden === 1 ? "is" : "are"} in the selection below, or you removed ${all - hidden === 1 ? "it" : "them"}. ` : ""}Here, the best local matches come first. They are not saved, unless you include them.`} Text that went to Jev before cannot be called back.`);
      this.drawNotices(content);
      this.orderEl.hidden = !settled || !review.ordered;
      this.rows = this.place(this.listEl, this.rows, rows);
      this.drawNews(settled ? content.reading : undefined, shown);
      this.drawUndo(settled ? content.undo : undefined, against);
      this.drawRemoved(settled ? review.removed : [], content.unreadable, against);
    }, anew);
    return true;
  }

  private drawNews(reading: Reading | undefined, shown: ShownPassage[]): void {
    this.newsLine.show(reading, (parent, { path, lineStart, ...block }) => {
      parent.setAttribute(SHOWS_NOTE, path);
      this.sourceLink(this, parent, path, () => lineStart);
      parent.createDiv({ cls: "qq-excerpt", text: excerpt({ path, lineStart, ...block }) });
    });
    const news = reading?.news?.shown, told = shown.map(({ judgement, covers }) => ({ own: news?.get(judgement.candidate.id), near: covers.map(({ candidate }) => news?.get(candidate.id)).find(Boolean) }));
    const last = told.map(({ own, near }) => Boolean(own ?? near)).lastIndexOf(true);
    this.rows.forEach((row, i) => row.tell(told[i]?.own, told[i]?.near, i < last));
  }

  /** The passage after this one that the reader has not read yet. */
  private toNews(from: number): void {
    const row = this.rows.find((row, i) => i > from && row.news);
    row?.el.scrollIntoView({ block: "center" });
    row?.el.focus({ preventScroll: true });
  }

  /** What the reader must know about a mark that was not made. */
  tellNews(text: string): void { this.newsLine.say(text); }

  /** Only when it changed: a button that is drawn again would drop the focus. */
  private drawSaved(saved: readonly TFile[]): void {
    const now = saved.map(({ path }) => path).join("\n");
    this.savedEl.hidden = !saved.length;
    if (now === this.savedDrawn) return;
    this.savedDrawn = now;
    this.savedEl.empty();
    for (const file of saved.slice(0, SAVED_NAMED)) {
      const row = this.savedEl.createDiv({ cls: "qq-saved-note" });
      row.createSpan({ text: `Saved before in “${file.path.split("/").pop()!.replace(/\.md$/, "")}”.` });
      this.button(this, row, "compare-saved", "See what would change", () => this.actions.compareSaved(file));
    }
    if (saved.length > SAVED_NAMED) this.savedEl.createDiv({ cls: "qq-status", text: `And in ${saved.length - SAVED_NAMED} older. In such a note, use the command “See what would change in this saved selection”.` });
  }

  private drawUnreadable(paths: readonly string[]): void {
    this.unreadableEl.hidden = !paths.length;
    const named = paths.slice(0, 5).join(", "), more = paths.length - 5;
    this.unreadableText.setText(paths.length ? `Not searched, because ${paths.length === 1 ? "this note" : `these ${paths.length} notes`} could not be read: ${named}${more > 0 ? ` and ${more} more` : ""}. ` : "");
  }

  private folded(from: Folded["from"]): Folded {
    const el = this.container.createEl("details", { cls: "qq-below" }), summary = el.createEl("summary"), about = el.createEl("p"), list = el.createDiv({ attr: { role: "list" } });
    const folded: Folded = { el, summary, about, list, rows: [], count: 0, busy: false, from, more: this.button(this, el, "more", `Show next ${BELOW_PAGE}`, () => { void this.showMore(folded); }) };
    this.registerDomEvent(el, "toggle", () => { if (el.open && !folded.count) void this.showMore(folded); });
    return folded;
  }
  private page({ from, count }: Folded, content: PanelContent): ShownPassage[] {
    return from(content).slice(0, count).map(judgement => ({ judgement, block: judgement.candidate, covers: [] }));
  }
  private async showMore(folded: Folded): Promise<void> {
    if (folded.busy || !this.content) return;
    folded.busy = true;
    folded.count += BELOW_PAGE;
    try { await this.show(this.content); } finally { folded.busy = false; }
  }
  /** Returns how many passages the list has, drawn or not. */
  private unfold(folded: Folded, rows: Row[], content: PanelContent): number {
    const all = folded.from(content).length;
    folded.el.hidden = !all;
    folded.rows = this.place(folded.list, folded.rows, rows);
    folded.more.hidden = folded.rows.length >= all;
    return all;
  }

  /** Draw the passages that are new; keep the ones already drawn. Nothing on screen changes yet. */
  private async build(existing: Row[], passages: ShownPassage[], content: PanelContent, below: boolean): Promise<Row[] | undefined> {
    const known = new Map(existing.map(row => [row.key, row])), rows: Row[] = [];
    const count = passages.length;
    for (const [index, passage] of passages.entries()) {
      const { judgement, block } = passage, narrow = block === judgement.candidate;
      const ref = content.review.refs.get(judgement.candidate.id);
      const key = ref ? refKey(ref) : judgement.candidate.id;
      const newcomer = content.settled && content.review.ordered && judgement.place === undefined && !judgement.manuallyIncluded;
      const signature = JSON.stringify([drawn(judgement.candidate), !below && narrow, content.spec.adjacent, judgement.candidate.path, judgement.candidate.headingPath, judgement.score, judgement.contribution,
        isAgainst(content.spec.criteria) && content.spec.question, judgement.manuallyIncluded, judgement.unjudged, judgement.changed, judgement.kept?.why, judgement.readBefore, content.settled, newcomer, content.review.result.selection]);
      let row = known.get(key);
      if (row?.signature !== signature) {
        row = await this.draw(key, signature, passage, content, below, newcomer);
        if (this.closed) { row.owner.unload(); return undefined; }
      }
      row.refresh(judgement, index + 1, count);
      rows.push(row);
    }
    return this.closed ? undefined : rows;
  }

  /** Put rows in order, moving as few as possible: a node that stays put keeps its focus and an unfinished tap. */
  private place(list: HTMLElement, before: Row[], after: Row[]): Row[] {
    const kept = new Set(after);
    for (const row of before) if (!kept.has(row)) { this.removeChild(row.owner); row.el.remove(); }
    let next = list.firstElementChild;
    for (const row of after) {
      if (row.el === next) next = next.nextElementSibling;
      else list.insertBefore(row.el, next);
    }
    return after;
  }

  private async draw(key: string, signature: string, { judgement: first, block: drawnAs }: ShownPassage, { spec, review, settled }: PanelContent, below: boolean, newcomer: boolean): Promise<Row> {
    const { app, actions } = this, against = isAgainst(spec.criteria), local = review.result.selection === "local";
    const owner = new Component(), el = createDiv({ cls: "qq-result", attr: { role: "listitem" } });
    this.addChild(owner);
    el.tabIndex = -1;
    el.dataset.qqRow = key;
    el.setAttribute(SHOWS_NOTE, first.candidate.path);
    const meta = el.createDiv({ cls: "qq-result-meta" });
    const ordinal = meta.createSpan({ cls: "qq-live" });
    this.sourceLink(owner, meta, first.candidate.path, () => row.judgement.candidate.lineStart);
    const novelty = meta.createSpan({ cls: "qq-novelty" });
    novelty.hidden = true;
    const alone = meta.createSpan({ cls: "qq-novelty", text: "Only in this try" });
    alone.hidden = true;
    meta.createSpan({ cls: "qq-breadcrumb", text: first.candidate.headingPath.join(" › ") });
    if (!local && !first.unjudged && !first.kept && spec.criteria.mode === "default") meta.createSpan({ text: first.contribution });
    if (first.manuallyIncluded && !against) meta.createSpan({ text: "Manually included" });
    if (newcomer) meta.createSpan({ text: "New since you set the order" });
    meta.createSpan({ cls: "qq-score", text: first.kept ? `${first.kept.marked ? "Private" : "Held back"} · local match${first.readBefore ? " · Jev read it before for this question" : ""}` : against ? verdict(first, review.result.selection) : local ? "Local match" : first.unjudged ? "Local match · not judged" : `Jev score ${first.score.toFixed(2)}${first.changed ? " · changed since Jev read it" : ""}` });
    if (first.kept && first.manuallyIncluded && against) meta.createSpan({ text: "You: argues against it" });
    if (against) el.createDiv({ cls: "qq-status", text: whyFound(spec.question, first.candidate) });
    if (first.kept) el.createDiv({ cls: "qq-status", text: first.kept.marked ? `Kept from Jev, because ${first.kept.why}.` : `Held back, because ${first.kept.why}. To let Jev read this note, write private: false in its properties.` });
    const content = el.createDiv({ cls: "qq-source-content" });

    let serial = 0, markdown: Component | undefined, current = "";
    owner.register(() => { serial++; });
    const show = async (block: Block): Promise<void> => {
      const version = ++serial, child = new Component(), stage = createDiv({ cls: "qq-source-content" });
      current = drawn(block);
      if (markdown) owner.removeChild(markdown);
      markdown = owner.addChild(child);
      try { await MarkdownRenderer.render(app, inertQueryBlocks(displayText(block)), stage, block.path, child); }
      catch {
        if (version === serial) content.setText("Could not render this passage. Open its source note.");
        return;
      }
      if (version !== serial) return;
      content.empty();
      content.appendChild(stage);
    };

    const bar = el.createDiv({ cls: "qq-passage-actions" });
    // The Selection may have drawn it with its own words only; see visibleSelection.
    let nearby = below || drawnAs === first.candidate ? 0 : spec.adjacent ?? 0;
    const shownBlock = () => nearby ? this.expand(row.judgement.candidate, nearby) : row.judgement.candidate;
    const expandButton = this.button(owner, bar, "nearby", nearby ? "Hide nearby text" : "Show nearby text", () => {
      nearby = nearby ? 0 : spec.adjacent || 1;
      expandButton.setText(nearby ? "Hide nearby text" : "Show nearby text");
      void show(shownBlock());
    });
    const next = this.button(owner, bar, "next-news", "Next new one", () => this.toNews(this.rows.indexOf(row)));
    next.hidden = true;
    const arrows: Array<{ el: HTMLElement; name: string; blocked(position: number, count: number): boolean }> = [];
    if (settled) {
      if (below || (against && !first.manuallyIncluded)) this.button(owner, bar, "include", against ? "It argues against" : "Include passage", () => actions.include(row.judgement));
      if (!below) {
        if (first.manuallyIncluded) this.button(owner, bar, "undo", against ? "Take back" : "Undo inclusion", () => actions.undoInclusion(row.judgement));
        this.button(owner, bar, "remove", against ? "It does not" : "Remove", () => actions.remove(key));
      }
      // Without a Jev key there is no one to keep it from.
      if (review.result.keeps && !first.kept?.marked) this.button(owner, bar, "keep-private", "Keep note private", () => actions.keepPrivate(first.candidate.path));
      if (!below) {
        const pair = bar.createDiv({ cls: "qq-move" });
        for (const [by, name, icon] of [[-1, "Move up", "arrow-up"], [1, "Move down", "arrow-down"]] as const) {
          // Stays focusable at either end: a disabled button would drop the reader's focus on arrival.
          const button = this.button(owner, pair, name, "", () => { if (button.getAttribute("aria-disabled") !== "true") actions.move(key, by); }, { key, by });
          setIcon(button, icon);
          arrows.push({ el: button, name, blocked: (position, count) => position === (by < 0 ? 1 : count) });
        }
      }
    }

    const row: Row = {
      key, signature, el, owner, judgement: first, news: false,
      only: yes => { alone.hidden = !yes; },
      tell: (own, near, more) => {
        row.news = Boolean(own ?? near);
        el.toggleAttribute("data-qq-new", row.news);
        novelty.setText(own ? NOVELTIES[own] : near ? `Nearby text: ${NOVELTIES[near].toLowerCase()}` : "");
        novelty.hidden = !row.news; next.hidden = !row.news || !more;
      },
      refresh: (judgement, position, count) => {
        row.judgement = judgement;
        // Text, not aria-label: Obsidian turns that into a tooltip over the whole passage.
        ordinal.setText(`Passage ${position} of ${count}: `);
        for (const arrow of arrows) {
          arrow.el.setAttribute("aria-label", `${arrow.name}, passage ${position} of ${count}`);
          arrow.el.setAttribute("aria-disabled", String(arrow.blocked(position, count)));
        }
        const block = shownBlock();
        if (current && drawn(block) !== current) { this.newsLine.changed(); void show(block); }
      },
    };
    await show(shownBlock());
    return row;
  }

  private drawFacts({ stats: s, selection }: QueryResult, shown: number, { report }: Sending): void {
    this.factsEl.empty();
    this.detailsEl.hidden = !s;
    if (!s) return;
    const line = (text: string) => this.factsEl.createDiv({ cls: "qq-status", text });
    this.detailsSummary.setText(`${shown} shown · ${selection === "local" ? `${s.shortlisted} local matches` : `${s.checked} checked by Jev`}${s.unjudged > s.changed ? ` · ${s.unjudged - s.changed} not judged` : ""}${s.changed ? ` · ${s.changed} changed since` : ""}${s.private ? ` · ${s.private} private` : ""}${s.held ? ` · ${s.held} held back` : ""}`);
    line(`Shortlisted ${s.shortlisted} passages from ${s.searchable} searchable blocks · ${s.overlapRemoved} overlaps removed${s.truncated ? ` · Window limit ${s.windowLimit} reached; more matches were available` : ""}.`);
    line(selection === "local"
      ? "Local matches · Jev minimum score does not apply."
      : `${s.checked} checked · ${s.unjudged - s.changed} not judged · ${s.changed} changed since Jev read ${s.changed === 1 ? "it" : "them"} · ${s.skipped} too long · ${s.private} private · ${s.held} held back · ${s.passed} meet minimum score ${s.threshold}.`);
    if (report?.requests) line(`Last check: ${report.answered.toLocaleString()} of ${passages(report.total)} answered · ${report.requests.toLocaleString()} requests, ${report.repeats.toLocaleString()} of them again because Jev was busy · Jev read ${report.inputTokens.toLocaleString()} input tokens in ${(report.requestMs / 1000).toFixed(1)}s.`);
    if (s.contextChars) line(`Explicit context: ${s.contextChars.toLocaleString()} / ${MAX_CONTEXT_CHARS.toLocaleString()} characters.`);
    line("Nearby text is not saved.");
  }

  /** The Removed list can be a screen away, so what was removed and the way back also stay where it stood. */
  private drawUndo(undo: PanelContent["undo"], against: boolean): void {
    this.undoEl?.remove(); this.undoEl = undefined;
    if (this.undo) this.removeChild(this.undo);
    this.undo = undefined;
    if (!undo?.passage.block) return;
    const el = this.undoEl = createDiv({ cls: "qq-undo" }), owner = this.undo = this.addChild(new Component());
    el.dataset.qqUndo = undo.key;
    el.createSpan({ cls: "qq-excerpt", text: `${against ? "Does not argue against it" : "Removed"}: ${excerpt(undo.passage.block)}` });
    this.button(owner, el, "put-back", "Put back", () => this.actions.putBack(undo.passage));
    const before = undo.after === undefined ? undefined : this.rows.find(row => row.key === undo.after);
    this.listEl.insertBefore(el, before ? before.el.nextSibling : this.listEl.firstChild);
  }

  private drawNotices({ spec, review, shown, settled, unreadable }: PanelContent): void {
    const { result, missing, removed, outside } = review, owner = this.notices = this.replace(this.notices);
    this.noticesEl.empty();
    if (spec.stray) this.noticesEl.createDiv({ cls: "qq-warning", text: `The line “${spec.stray}” is read as words of the question, so the whole vault is searched. To look only there, write “question: ” before the question.` });
    if (spec.aside) this.noticesEl.createDiv({ cls: "qq-warning", text: `The properties of this note have ${spec.aside.map(name => `“${name}”`).join(", ")}. A question does not use them, so the whole vault is searched. To look only there, write such a line in the block of the question, with a line “question: ”.` });
    if (outside) this.noticesEl.createDiv({ cls: "qq-status", text: `${passages(outside)} that you included ${outside === 1 ? "is" : "are"} outside these notes, so not shown and not saved. ${outside === 1 ? "It returns" : "They return"} when the question looks there.` });
    if (result.warning) this.noticesEl.createDiv({ cls: "qq-warning", text: result.warning });
    if (settled) for (const lost of missing) {
      const warning = this.noticesEl.createDiv({ cls: "qq-warning", text: unreadable.includes(lost.entry.path) ? `Manual inclusion not shown: ${lost.entry.path} could not be read. ` : `${lost.message} ` });
      warning.dataset.qqRow = `${lost.entry.path}\u0000${lost.entry.fingerprint}`;
      this.button(owner, warning, "forget", "Remove inclusion", () => this.actions.forgetInclusion(lost));
    }
    if (isAgainst(spec.criteria) && result.status !== "error") {
      if (claimsNothing(spec.question)) this.noticesEl.createDiv({ cls: "qq-warning", text: "This is a question. A question claims nothing, so nothing can argue against it. Write the answer that you expect." });
      if (spec.scope && result.error) this.noticesEl.createDiv({ cls: "qq-status", text: result.error });
      const about = overview(result, shown);
      if (about) this.noticesEl.createDiv({ cls: "qq-status qq-overview", text: about });
    }
    else if (result.status !== "ready") this.noticesEl.createDiv({ cls: result.status === "error" ? "qq-error" : "qq-status", text: result.error ?? NOTHING_FOUND });
    else if (!shown.length && removed.length) this.noticesEl.createDiv({ cls: "qq-status", text: "You removed every passage. Put one back to save it." });
  }

  private drawRemoved(removed: RemovedPassage[], unreadable: readonly string[], against: boolean): void {
    const owner = this.removed = this.replace(this.removed);
    this.removedEl.hidden = !removed.length;
    this.removedSummary.setText(against ? `You said that these do not argue against it (${removed.length})` : `Removed (${removed.length})`);
    this.removedList.empty();
    for (const passage of removed) {
      const el = this.removedList.createDiv({ cls: "qq-removed-passage", attr: { role: "listitem" } });
      el.dataset.qqRow = refKey(passage.refs[0]);
      el.setAttribute(SHOWS_NOTE, passage.path);
      const about = el.createDiv();
      const { block, state } = passage;
      if (block) this.sourceLink(owner, about, passage.path, () => block.lineStart); else about.createSpan({ text: passage.path });
      if (block) about.createDiv({ cls: "qq-excerpt", text: excerpt(block) });
      if (state === "dormant") about.createDiv({ cls: "qq-status", text: "Not among the matches now. It stays removed if it returns." });
      if (state === "lapsed" && unreadable.includes(passage.path)) about.createDiv({ cls: "qq-status", text: "Its note could not be read. It stays removed." });
      else if (state === "lapsed") about.createDiv({ cls: "qq-status", text: "This passage changed, moved or was deleted after you removed it. If it matches, it is shown again." });
      this.button(owner, el, "put-back", state === "active" ? "Put back" : "Forget removal", () => this.actions.putBack(passage));
    }
  }

  private replace(old: Component | undefined): Component {
    if (old) this.removeChild(old);
    return this.addChild(new Component());
  }

  /**
   * Change what is on screen without moving the reader. The passage they acted on, or have
   * focus in, or see first, stays at the same height; focus stays on the same control, or goes
   * to the same control of the passage that took its place.
   */
  private holding(touched: string | undefined, change: () => void, anew = false): void { this.arrivals.during(() => this.keepPlace(touched, change, anew)); }
  private keepPlace(touched: string | undefined, change: () => void, anew: boolean): void {
    const { container } = this, doc = container.ownerDocument;
    const gone = (el: Element) => !el.isConnected || Boolean(el.closest("[hidden], .qq-held"));
    const active = doc.activeElement as HTMLElement | null;
    const focused = active && active !== container && container.contains(active) ? active : undefined;
    // Of the marks: they belong to no passage, and a second Enter must not act on one.
    const ofNews = Boolean(focused?.closest(".qq-news"));
    const focusedRow = focused?.closest<HTMLElement>("[data-qq-row]") ?? undefined;
    const list = focusedRow?.parentElement ?? undefined, index = list && focusedRow ? this.rowsIn(list).indexOf(focusedRow) : -1;

    const scroller = this.scroller(), frame = scroller?.getBoundingClientRect();
    const seen = this.rowsIn(container).filter(el => !gone(el)).map(el => ({ el, key: el.dataset.qqRow, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }));
    const inView = (row: { top: number; bottom: number }) => Boolean(frame && row.bottom > frame.top && row.top < frame.bottom);
    let first = seen.findIndex(row => row.key === touched && inView(row));
    if (first < 0) first = seen.findIndex(row => row.el === focusedRow && inView(row));
    if (first < 0) first = seen.findIndex(inView);
    // While Stop is on the screen it keeps its place there, before any passage: a hand may be on its way to it.
    // So do the buttons of the marks just after a press on one of them.
    const stop = this.newsLine.held() ?? this.stopButton, stopBox = gone(stop) ? undefined : stop.getBoundingClientRect(), holdStop = touched === undefined && stopBox && inView(stopBox);
    // A pointer that rests on a control: a late result must not put another one under it. The list of what other tries find is outside this view, and scrolls with it.
    const under = touched === undefined && scroller ? Array.from(scroller.querySelectorAll<HTMLElement>(":is(button, a, summary, input):hover")).pop() : undefined, underBox = under && !gone(under) ? under.getBoundingClientRect() : undefined;
    const anchor = seen[first], anchorList = anchor?.el.parentElement, slot = anchorList ? this.rowsIn(anchorList).indexOf(anchor.el) : -1;

    change();

    // Another question: its best passage comes first, and no passage of the last one is worth holding.
    if (anew) {
      scroller?.scrollTo({ top: 0 });
      // On a low screen the lines above the list would fill all of it, and a person who types would see no passage.
      const best = scroller && this.rowsIn(this.listEl)[0], down = best ? best.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0;
      if (scroller && down > scroller.clientHeight / 2) scroller.scrollTop = down;
    }
    else if (scroller && holdStop && !gone(stop)) scroller.scrollTop += stop.getBoundingClientRect().top - stopBox.top;
    else if (scroller && under && underBox && inView(underBox) && !gone(under)) scroller.scrollTop += under.getBoundingClientRect().top - underBox.top;
    else if (scroller && anchor) {
      // Whatever took a vanished passage's slot takes its height too; past the end, the one above keeps its own.
      const heir = !gone(anchor.el) ? undefined : this.undoEl?.dataset.qqUndo === anchor.key ? this.undoEl
        : anchorList && !gone(anchorList) ? this.rowsIn(anchorList)[slot] : undefined;
      const above = seen.slice(0, first).reverse().find(row => !gone(row.el));
      const [el, top] = !gone(anchor.el) ? [anchor.el, anchor.top] : heir ? [heir, anchor.top] : above ? [above.el, above.top] : [];
      if (el && top !== undefined) scroller.scrollTop += el.getBoundingClientRect().top - top;
    }
    if (!focused || doc.activeElement === focused && !gone(focused)) return;
    const target = !gone(focused) ? focused : ofNews ? this.container : this.successor(focused.dataset.qqAction, focusedRow?.dataset.qqRow ?? touched, list, index);
    target.focus({ preventScroll: true });
    if (touched !== undefined) target.scrollIntoView({ block: "nearest" });
  }

  private successor(action: string | undefined, key: string | undefined, list: HTMLElement | undefined, index: number): HTMLElement {
    // Not to a control of a passage: a second Enter would act on that. From here the next Tab reaches Stop.
    if (!key && (action === undefined || action === "send" || action === "stop")) return this.container;
    const control = (row: HTMLElement | undefined, name = action) => row && (row.querySelector<HTMLElement>(`[data-qq-action="${name}"]:not([hidden])`) ?? row);
    const rows = list && !list.closest("[hidden]") ? this.rowsIn(list) : [];
    return control(rows.find(row => row.dataset.qqRow === key) ?? rows[Math.min(index, rows.length - 1)])
      ?? control(this.rows.find(row => row.key === key)?.el, "remove") ?? control(this.rows[0]?.el, "remove") ?? control(this.rowsIn(this.removedList)[0], "put-back") ?? this.container;
  }

  private rowsIn(parent: HTMLElement): HTMLElement[] { return Array.from(parent.querySelectorAll<HTMLElement>("[data-qq-row]")); }

  private scroller(): HTMLElement | undefined {
    const view = this.container.ownerDocument.defaultView;
    for (let el = this.container.parentElement; el && view; el = el.parentElement) if (/auto|scroll/.test(view.getComputedStyle(el).overflowY)) return el;
    return undefined;
  }

  private sourceLink(owner: Component, parent: HTMLElement, path: string, line: () => number): void {
    const link = parent.createEl("a", { text: path, href: "#" });
    link.dataset.qqAction = "source";
    owner.registerDomEvent(link, "click", event => {
      event.preventDefault();
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return;
      void this.app.workspace.getLeaf(event.ctrlKey || event.metaKey).openFile(file, { eState: { line: Math.max(0, line() - 1) } });
    });
  }

  /**
   * A press just after a control arrived was meant for what stood there before. `onePress` has already taken away the
   * second half of a double press. Arrows go further: where the page has no room to hold the passage under the
   * pointer, pressing the same spot again still moves the passage the reader is moving.
   */
  private untimely(event: MouseEvent, control: HTMLElement): boolean {
    const { stopWas, moving } = this, { clientX: x, clientY: y } = event, action = control.dataset.qqAction;
    if (action === "stop") return false; // Stop always counts.
    if (moving?.action === action && near(moving, event, MOVING_MS)) return false;
    if (stopWas && performance.now() - stopWas.at < GONE_MS && x >= stopWas.box.left && x <= stopWas.box.right && y >= stopWas.box.top && y <= stopWas.box.bottom) return true;
    // Check looks at this by itself, says why it sent nothing, and has a way through on a page that goes on moving.
    return action !== "send" && this.arrivals.justCame(control);
  }

  private button(owner: Component, parent: HTMLElement, action: string, text: string, press: (event: MouseEvent) => void, move?: { key: string; by: -1 | 1 }): HTMLElement {
    const button = parent.createEl("button", { text, attr: { type: "button" } });
    button.dataset.qqAction = action;
    owner.registerDomEvent(button, "click", event => {
      if (!event.detail) { press(event); return; } // From the keyboard or a screen reader: no pointer to be still.
      const { moving } = this, spot = { x: event.clientX, y: event.clientY, at: performance.now() };
      if (move && moving?.action === action && near(moving, event, MOVING_MS)) {
        this.moving = { ...moving, at: spot.at };
        this.actions.move(moving.key, moving.by);
        return;
      }
      this.moving = move && { ...spot, action, ...move };
      press(event);
    });
    return button;
  }
}
