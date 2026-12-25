import type { AnswerNow, News, Novelty } from "./news";
import { displayText } from "./markdown";
import type { MakeButton } from "./send-request";
import type { Block } from "./types";

/** What the reader read of this question before, beside the answer that is on the screen now. */
export interface Reading {
  answer: AnswerNow;
  /** It names the question: what one read of another one says nothing here. */
  question: string;
  /** What stands on the screen of each passage, with its headings and nearby text, in order. */
  passages: string[];
  /** Nearby text is shown. */
  nearby: boolean;
  /** Only so many matches were looked at, and there are more. */
  only?: number;
  /** Absent when the question was not marked as read on this device. */
  news?: News;
  /** The last mark can be taken back. */
  undo: boolean;
  /** Why nothing is known: the storage of the device failed. */
  fault?: string;
  /** The storage of the device has not answered yet. */
  waiting?: boolean;
  /** The answer cannot be marked here: the question is only tried. */
  fixed?: true;
}

/** What the label of a passage says. Of one that was read, nothing. */
export const NOVELTIES: Record<Novelty, string> = { new: "New since you read", listed: "New in this list", changed: "Changed since you read it", replaced: "Changed or replaced since you read" };

/** A list that changed this short a time ago was perhaps not seen. */
const SEEN_MS = 1000;
/** Undo comes where the hand is after a press on the button beside it. */
const AGAIN_MS = 600;
/** So long after a press the buttons keep their place on the screen. */
const HELD_MS = 2000;
const NAMED = 25;
const count = (of: number, one: string, many = `${one}s`): string => `${of.toLocaleString()} ${of === 1 ? one : many}`;
const day = (at: number): string => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Above the passages: when they were marked as read, what came, changed or went since then, and the button that marks them. */
export class NewsLine {
  private readonly el: HTMLElement;
  private readonly what: HTMLElement;
  private readonly row: HTMLElement;
  private readonly first: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly undo: HTMLElement;
  private readonly said: HTMLElement;
  private readonly gone: Folded;
  private readonly elsewhere: Folded;
  private readonly more: Folded;
  private reading?: Reading;
  private changedAt = -Infinity;
  private undoSince = -Infinity;
  private pressedAt = -Infinity;
  /** Of a question that was never marked: what stood there when it was opened. */
  private begun?: { question: string; passages: Set<string> };

  constructor(parent: HTMLElement, button: MakeButton, actions: { mark(answer: AnswerNow): void; undo(): void; first(): void }) {
    this.el = parent.createDiv({ cls: "qq-news" });
    // The buttons come first and keep their places, so that a second press never meets the opposite of the first.
    const row = this.row = this.el.createDiv({ cls: "qq-send-actions" });
    this.mark = button(row, "mark-read", "Mark as read", () => {
      const { reading } = this;
      if (!reading || this.mark.getAttribute("aria-disabled") === "true") return;
      if (performance.now() - this.changedAt < SEEN_MS) { this.say("Nothing was marked. The passages changed just now. Look at them, then press again."); return; }
      this.say(""); this.pressedAt = performance.now(); actions.mark(reading.answer);
    });
    this.undo = button(row, "undo-read", "Undo mark", () => { if (this.reading?.undo && performance.now() - this.undoSince >= AGAIN_MS) { this.say(""); this.pressedAt = performance.now(); actions.undo(); } });
    this.first = button(row, "first-news", "Go to the first one", () => actions.first());
    this.undo.hidden = true;
    this.what = this.el.createEl("p");
    this.said = this.el.createEl("p", { cls: "qq-send-note", attr: { role: "status" } });
    this.said.hidden = true;
    this.gone = new Folded(this.el, "Their words are in no note that is searched now. The plugin kept no words, so it cannot show them.");
    this.elsewhere = new Folded(this.el, "They are still in your notes. They rank lower or have a low score now, you removed them, or a setting or the place where the question looks changed.");
    this.more = new Folded(this.el, "They rank lower, have a low score, or wait for a check by Jev. The best come first. When you mark the answer as read, they are not counted here again.");
    this.el.hidden = true;
  }

  say(text: string): void { this.said.setText(text); this.said.hidden = !text; }

  /** Something that stands on the screen has just changed. */
  changed(): void { this.changedAt = performance.now(); }
  /** The buttons, while a hand is perhaps still on one of them. */
  held(): HTMLElement | undefined { return performance.now() - this.pressedAt < HELD_MS ? this.row : undefined; }

  /** `source` draws the way to a passage and its first words. */
  show(reading: Reading | undefined, source: (parent: HTMLElement, block: Block) => void): void {
    const before = this.reading;
    this.reading = reading;
    this.el.hidden = !reading;
    if (!reading) return;
    this.row.hidden = reading.fixed === true;
    if (before?.question !== reading.question || before.passages.join("\0") !== reading.passages.join("\0")) this.changed();
    const { news, fault, waiting } = reading, labels = [...news?.shown.values() ?? []], of = (novelty: Novelty) => labels.filter(label => label === novelty).length;
    const told = news ? [of("new") && `${of("new").toLocaleString()} new`, of("changed") && `${of("changed").toLocaleString()} changed`, of("replaced") && `${of("replaced").toLocaleString()} changed or replaced`, of("listed") && `${of("listed").toLocaleString()} new in this list`, news.gone.length && `${news.gone.length.toLocaleString()} gone`].filter(Boolean).join(", ") : "";
    this.what.setText(fault ? `What you marked as read is not known now. ${fault}`
      : waiting ? "The storage of this device has not answered yet. So it is not known what you marked as read."
      : news ? `You marked this answer as read on this device: ${day(news.at)}. ${told ? `Since then: ${told}.` : reading.answer.shown.length ? "You read the words of all the passages below." : ""}${news.unsearched ? ` ${count(news.unsearched, "passage")} that you read ${news.unsearched === 1 ? "is in a note" : "are in notes"} that ${news.unsearched === 1 ? "is" : "are"} not searched now.` : ""}${notCompared(reading)}${reading.only === undefined ? "" : ` Only the best ${reading.only.toLocaleString()} matches are looked at. Others that came are not counted.`}`
      : `Mark this answer when you have read it. Later, the question shows what came, changed or went since then.${this.cameSoFar(reading)}`);
    const nothing = news && !told && !news.unsearched && !news.elsewhere.length && !news.more.length;
    this.mark.hidden = Boolean(fault || waiting);
    this.mark.setText(nothing ? "Marked as read" : "Mark as read"); this.mark.setAttribute("aria-disabled", String(Boolean(nothing)));
    this.first.hidden = !labels.length;
    if (reading.undo && !before?.undo) this.undoSince = performance.now();
    // Once there, it keeps its place, empty.
    if (reading.undo) this.undo.hidden = false;
    this.undo.classList.toggle("qq-held", !reading.undo);
    this.gone.show(news?.gone ?? [], n => `${count(n, "passage")} that you read ${n === 1 ? "is" : "are"} gone`, ({ path }) => path ?? "", (li, { path }) => li.setText(path === undefined ? "From a note that is not there now, or that has another name or place." : `From ${path}. The passage was deleted, changed, or moved to a note that is not searched.`));
    this.elsewhere.show(news?.elsewhere ?? [], n => `${count(n, "passage")} that you read ${n === 1 ? "is" : "are"} not in this list now`, ({ block, changed }) => `${block.id}${changed}${block.text}`, (li, { block, changed }) => { source(li, block); if (changed) li.createSpan({ cls: "qq-status", text: " Changed since you read it." }); });
    this.more.show(news?.more ?? [], n => `${count(n, "more passage")} came since then and ${n === 1 ? "matches, but is" : "match, but are"} not in this list`, block => block.id + block.text, source);
  }

  /** Before the first mark no passage has a label. So the line says that some came while the reader was reading. */
  private cameSoFar({ question, passages, news, waiting, fault }: Reading): string {
    if (news || waiting || fault) return "";
    if (this.begun?.question !== question) this.begun = { question, passages: new Set(passages) };
    const came = passages.filter(passage => !this.begun!.passages.has(passage)).length;
    return came ? ` Since you opened this question, ${count(came, "passage")} came or changed.` : "";
  }
}

/** What is drawn with the passages, and is no part of what is compared. */
function notCompared({ answer: { shown }, nearby }: Reading): string {
  const parts = [shown.some(({ headingPath }) => headingPath.length) && "headings", nearby && "nearby text that is no match itself", shown.some(block => /!\[/.test(displayText(block))) && "embedded notes and pictures"].filter(Boolean);
  return parts.length ? ` Not compared: ${parts.join(", ")}.` : "";
}

/** A list that is folded until the reader opens it, and that is drawn again only when it changed. */
class Folded {
  private readonly el: HTMLDetailsElement;
  private readonly summary: HTMLElement;
  private readonly list: HTMLElement;
  private drawn = "";

  constructor(parent: HTMLElement, help: string) {
    this.el = parent.createEl("details");
    this.summary = this.el.createEl("summary");
    this.el.createEl("p", { cls: "qq-status", text: help });
    this.list = this.el.createEl("ul");
  }

  show<T>(items: readonly T[], title: (count: number) => string, name: (item: T) => string, draw: (li: HTMLElement, item: T) => void): void {
    this.el.hidden = !items.length;
    this.summary.setText(items.length ? title(items.length) : "");
    const named = items.slice(0, NAMED), now = JSON.stringify([items.length, ...named.map(name)]);
    if (now === this.drawn) return;
    this.drawn = now;
    this.list.empty();
    for (const item of named) draw(this.list.createEl("li"), item);
    if (items.length > NAMED) this.list.createEl("li", { text: `and ${(items.length - NAMED).toLocaleString()} more` });
  }
}
