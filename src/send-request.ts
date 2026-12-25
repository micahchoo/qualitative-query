import type { Component } from "obsidian";
import { MORE_TRIES, type CheckReport } from "./check";
import { requestSizes } from "./jev";
import type { Kept } from "./private-notes";
import type { Offer, QueryStats } from "./types";

/** What is happening between a question and Jev, read when it is shown. */
export interface Sending { /** The check that runs, or the last one. */ report?: Readonly<CheckReport>; /** Passages at Jev without an answer. */ underWay: number }
export type MakeButton = (parent: HTMLElement, action: string, text: string, press: (event: MouseEvent) => void) => HTMLElement;
export const passages = (count: number): string => `${count.toLocaleString()} passage${count === 1 ? "" : "s"}`;

/** After the button moved, or what it sends changed, a press was perhaps meant for what was there before. */
const MOMENT_MS = 500;
const LOOK_MS = 100;
/** On a page that goes on moving, this press on the button counts, when nobody can have made it by double pressing. */
const MEANT = 3, APART_MS = 400;

/**
 * The offer: what one press of “Check” sends to Jev, and the button.
 *
 * It sits above answers that are already usable, so it can wait or be ignored: that sends nothing. It opens by
 * itself only when Jev has judged nothing yet; after that it is one line. One element for the life of the view, so
 * a refresh does not take away a number half typed.
 */
export class SendRequest {
  private readonly closedEl: HTMLElement;
  /** Only for a tried question whose words came from a private note. */
  private readonly emptyButton?: HTMLElement;
  private readonly endEl: HTMLElement;
  /** Which passages Jev refused, so that the reader can find them and leave them out. */
  private readonly refusedList: HTMLElement;
  private readonly el: HTMLDetailsElement;
  private readonly summary: HTMLElement;
  private readonly what: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly rest: HTMLElement;
  private readonly keptEl: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly after: HTMLElement;
  private readonly button: HTMLElement;
  private readonly refusedEl: HTMLElement;
  private offer?: Offer;
  /** The reader typed the number, so it stays when the offer changes. */
  private typed = false;
  private looking?: number;
  private at?: { x: number; y: number };
  private movedAt = -Infinity;
  private changedAt = -Infinity;
  /** Presses refused because the button moved, for this same offer. */
  private refusals = 0;
  private refusedAt = -Infinity;

  constructor(owner: Component, parent: HTMLElement, button: MakeButton, private readonly check: (offer: Offer, passages: number) => boolean, /** What else a reader of a tried question must know before a press. There the passages come first, and the reader unfolds this. */ private readonly about = "", /** Go on with nothing of the note that the words came from. */ empty?: () => void) {
    this.closedEl = parent.createEl("p", { cls: "qq-send-note" });
    if (empty) { this.emptyButton = button(parent, "start-empty", "Start with empty fields", () => empty()); this.emptyButton.hidden = true; }
    this.endEl = parent.createEl("p", { cls: "qq-send-note" });
    this.refusedList = parent.createEl("ul", { cls: "qq-send-note" });
    this.el = parent.createEl("details", { cls: "qq-send" });
    this.closedEl.hidden = this.endEl.hidden = this.refusedList.hidden = this.el.hidden = true;
    this.summary = this.el.createEl("summary");
    this.what = this.el.createEl("p");
    this.keptEl = this.el.createEl("p");
    this.detail = this.el.createEl("p", { cls: "qq-status" });
    const label = this.el.createEl("label", { cls: "qq-send-limit" });
    label.createSpan({ text: "Passages to check: " });
    this.input = label.createEl("input", { attr: { type: "number", min: "1", step: "1", inputmode: "numeric" } });
    this.after = label.createSpan();
    this.rest = this.el.createEl("p", { cls: "qq-status" });
    this.button = button(this.el.createDiv({ cls: "qq-send-actions" }), "send", "", event => this.press(event.detail > 0));
    this.button.addClass("mod-cta");
    if (about) this.el.createEl("p", { cls: "qq-status", text: about });
    // Under the button, so that saying why a press did not count does not move it.
    this.refusedEl = this.el.createEl("p", { cls: "qq-send-note", attr: { role: "status" } });
    this.refusedEl.hidden = true;
    owner.registerDomEvent(this.input, "input", () => { this.typed = true; this.describe(); });
    owner.registerDomEvent(this.input, "keydown", event => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (!event.repeat) this.press(false); } });
    owner.registerDomEvent(this.el, "toggle", () => this.look());
    owner.register(() => window.clearInterval(this.looking));
  }

  /** `offer` is absent when nothing waits, and while a check runs. `closed` is why the question has none, though something waits. */
  show(offer: Offer | undefined, { report, underWay }: Sending, stats?: QueryStats, closed?: Kept): void {
    const running = report?.over === false, before = this.offer;
    this.offer = running ? undefined : offer;
    const refused = report?.over ? offer?.passages.filter(({ key, alone }) => alone && report.refused.some(passage => passage.key === key)) ?? [] : [];
    this.closedEl.setText(closed ? `Jev cannot check this question, because ${closed.why}. Nothing of it is sent. ${closed.forGood ? "That stays so, whatever happens to that note now. To ask Jev, start with empty fields: then nothing of that note is left" : `To check it, ${closed.origin ? "remove the mark in that note, or bring the note back. Or start with empty fields: then nothing of it is left" : closed.marked ? "take that note out of the question, or remove the mark" : "change those words, or write private: false in the properties of the note that has them"}`}. The local matches are below.` : "");
    this.closedEl.hidden = !closed;
    if (this.emptyButton) this.emptyButton.hidden = !closed?.origin;
    this.endEl.setText(!closed && report?.over && (stats?.unjudged || report.changed || report.kept || report.held) ? ending(report, underWay, refused.length) : "");
    this.endEl.hidden = !this.endEl.textContent;
    this.refusedList.hidden = !refused.length;
    this.refusedList.empty();
    for (const { path, text } of refused.slice(0, NAMED)) this.refusedList.createEl("li", { text: `${path}: “${opening(text)}”` });
    if (refused.length > NAMED) this.refusedList.createEl("li", { text: `and ${passages(refused.length - NAMED)} more` });
    if (running) this.typed = false;
    if (!this.offer) { this.el.hidden = true; this.look(); return; }
    if (this.el.hidden) { this.el.hidden = false; if (!this.about) this.el.open = !stats?.checked && !report; this.refuse(""); }
    else if (before && !same(before, this.offer)) { this.changedAt = performance.now(); this.refusals = 0; }
    const unjudged = stats?.unjudged ?? this.offer.passages.length, changed = stats?.changed ?? 0;
    this.summary.setText(`${changed === unjudged ? `${passages(changed)} changed since Jev read ${changed === 1 ? "it" : "them"}` : `${passages(unjudged)} not judged by Jev${changed ? `, ${changed.toLocaleString()} of them changed since it read them` : ""}`}${this.el.open ? "" : " · Check more"}`);
    const kept = stats?.private ?? 0, notes = stats?.privateNotes ?? 0, held = stats?.held ?? 0;
    this.keptEl.setText([kept && `Not in this check: ${passages(kept)} from ${notes.toLocaleString()} private note${notes === 1 ? "" : "s"}.`, held && `Held back: ${passages(held)} that link${held === 1 ? "s" : ""} to a private note or repeat${held === 1 ? "s" : ""} one. Not every copy is recognized.`].filter(Boolean).join(" "));
    this.keptEl.hidden = !kept && !held;
    if (!this.typed) this.input.value = String(this.offer.passages.length);
    this.describe(); this.look();
  }

  private get wanted(): number { const value = Number(this.input.value); return Number.isSafeInteger(value) && value > 0 ? value : 0; }

  private press(pointer: boolean): void {
    const { offer, wanted } = this;
    if (!offer || !wanted) return;
    this.sample();
    const now = performance.now();
    if (now - this.changedAt < MOMENT_MS) { this.refuse("Nothing was sent. The offer changed just now. Read it, then press again."); return; }
    if (pointer && now - this.movedAt < MOMENT_MS) {
      if (now - this.refusedAt >= APART_MS) { this.refusals++; this.refusedAt = now; }
      if (this.refusals < MEANT) { this.refuse(this.refusals === 1 ? "Nothing was sent. The button moved just now. Press again." : "Nothing was sent. The button keeps moving. Press it once more, or press Enter."); return; }
    }
    this.refusals = 0;
    if (this.check(offer, wanted)) this.refuse("");
    else this.refuse("Nothing was sent. The question or the settings changed after this was shown. Look again, then press again.");
  }
  private refuse(text: string): void { this.refusedEl.setText(text); this.refusedEl.hidden = !text; }

  /** While the button can be pressed, know when it last moved. Nothing tells a page that something above it grew. */
  private look(): void {
    const visible = !this.el.hidden && this.el.open;
    if (visible === (this.looking !== undefined)) return;
    window.clearInterval(this.looking);
    this.looking = visible ? window.setInterval(() => this.sample(), LOOK_MS) : undefined;
    this.at = undefined;
    if (visible) this.sample();
  }
  private sample(): void {
    const { left: x, top: y } = this.button.getBoundingClientRect(), { at } = this;
    if (!at || Math.abs(at.x - x) > 1 || Math.abs(at.y - y) > 1) { this.movedAt = performance.now(); this.at = { x, y }; }
  }

  private describe(): void {
    const { offer, wanted } = this;
    if (!offer) return;
    const all = offer.passages.length, going = offer.passages.slice(0, wanted), notes = new Set(going.map(({ path }) => path)).size, refused = going.filter(({ alone }) => alone).length;
    const characters = going.reduce((sum, { text }) => sum + text.length, 0), { requests, total } = requestSizes(offer, wanted);
    this.after.setText(` of ${all.toLocaleString()}`);
    this.button.setAttribute("aria-disabled", String(!wanted));
    this.button.setText(wanted ? `Check ${passages(going.length)}` : "Check passages");
    this.what.setText(wanted
      ? `Check sends this to Jev at TypeSafe: ${passages(going.length)} from ${notes.toLocaleString()} note${notes === 1 ? "" : "s"}, ${characters.toLocaleString()} characters of your text.${offer.scoresUnread ? " Saved scores could not be read, so Jev may have judged some of these before." : ""}${refused ? ` Jev refused ${refused === 1 ? "one of these before: it goes last, in" : `${refused.toLocaleString()} of these before: they go last, each in`} a request of its own.` : ""}`
      : "Enter a whole number, 1 or more.");
    this.detail.hidden = !wanted;
    this.detail.setText(`With the question, its rules and ${offer.context ? `${offer.context.length.toLocaleString()} characters of context notes in each request` : "no context notes"}: ${total.toLocaleString()} characters in ${requests.toLocaleString()} request${requests === 1 ? "" : "s"}. `
      + `If Jev is busy, a request goes again, at most ${MORE_TRIES} more times. If a connection drops, the network can repeat a request. Passages that are new or change after this are not sent. They wait for you to press Check again.`);
    this.rest.hidden = !wanted || going.length >= all;
    this.rest.setText(`The best local matches go first. The other ${passages(all - going.length)} stay unjudged, and good answers can be among them.`);
  }
}

/** Refused passages that are named, at most. */
const NAMED = 20;
/** The first words of a passage, without the headings that go with it. */
function opening(text: string): string {
  const words = text.replace(/^\[Headings: .*\]\n/, "").replace(/\s+/g, " ").trim();
  return words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words;
}

/** What the reader must know about a check that did not do all it was asked. */
function ending({ reason, changed, kept, held, repeats }: Readonly<CheckReport>, underWay: number, refused: number): string {
  return [
    reason && `${reason} Nothing more is sent.${underWay ? ` ${passages(underWay)} ${underWay === 1 ? "was" : "were"} already on the way.` : ""}`,
    reason && repeats ? `Jev was busy, so ${repeats.toLocaleString()} request${repeats === 1 ? "" : "s"} went again.` : "",
    changed ? `${passages(changed)} changed after you saw ${changed === 1 ? "it" : "them"}, so ${changed === 1 ? "it was" : "they were"} not sent.` : "",
    kept ? `${passages(kept)} became private after you saw ${kept === 1 ? "it" : "them"}, so ${kept === 1 ? "it was" : "they were"} not sent.` : "",
    held ? `${passages(held)} ${held === 1 ? "was" : "were"} held back, because a note that ${held === 1 ? "it links" : "they link"} to or repeat${held === 1 ? "s" : ""} became private.` : "",
    refused ? `Jev refused ${refused === 1 ? "the passage below. The next check sends it last, in" : "the passages below. The next check sends them last, each in"} a request of its own.` : "",
  ].filter(Boolean).join(" ");
}

function same(a: Offer, b: Offer): boolean {
  return a.question === b.question && a.context === b.context && a.model === b.model && a.batchSize === b.batchSize && a.scoresUnread === b.scoresUnread
    && a.passages.length === b.passages.length && a.passages.every(({ key, path }, i) => key === b.passages[i].key && path === b.passages[i].path);
}
