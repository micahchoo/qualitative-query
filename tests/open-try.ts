import { TryView, type TryHost } from "../src/try-view";
import type { ClosedTries, TriesState } from "../src/tries";
import { newWording, type Wording } from "../src/wording";
import { open as openQuestion, settle } from "./open-question";

/** Obsidian's part of a tab in these tests: see `ItemView` in the stub. */
type Tab = TryView & { open(): Promise<void>; close(): Promise<void> };
export const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

/** A vault with one saved question, and a tab where words are tried. */
export async function openTry(notes: Record<string, string>, options: Parameters<typeof openQuestion>[1] = {}, words: Partial<Wording> = {}) {
  const v = openQuestion(notes, options), closed: ClosedTries[] = [], passed: TriesState[] = [];
  const host: TryHost = Object.assign(v.host, { scopes: v.scopes, privacy: v.privacy, closed,
    lastClosed: () => closed[closed.length - 1], forgetClosed: (entry: ClosedTries) => { closed.splice(closed.indexOf(entry), 1); }, closedTry: (entry: ClosedTries) => { closed.push(entry); }, openTry: async (state: TriesState) => { passed.push(state); }, openPair: async () => {}, triesChanged: () => {} });
  const tab = async (state?: unknown) => { const view = new TryView({ app: v.host.app } as never, host) as unknown as Tab; await view.open(); await view.setState(state ?? {}, { history: false }); return view; };
  let view = await tab(Object.keys(words).length ? { tries: [{ wording: newWording(words) }], at: 0, choices: "" } : undefined);
  const el = () => view.contentEl, q = <T extends HTMLElement>(selector: string) => el().querySelector<T>(selector);
  const seen = (node: Element) => !node.closest("[hidden], .qq-held");
  const rows = () => Array.from(el().querySelectorAll<HTMLElement>(".qq-result")).filter(row => !row.closest(".qq-below") && seen(row));
  return { ...v, host, closed, passed, tab,
    get tried() { return view; }, set tried(next: Tab) { view = next; },
    el, q, rows,
    field: () => q<HTMLTextAreaElement>(".qq-try-words")!, answer: () => q<HTMLElement>(".qq-try-answer > div")!,
    status: () => q(".qq-try-status")!.textContent!, said: () => Array.from(el().querySelectorAll<HTMLElement>(".qq-try-top > p[role=status]")).filter(seen).map(node => node.textContent).join(""),
    found: () => rows().map(row => row.querySelector(".qq-source-content")!.textContent!),
    alone: () => rows().filter(row => Array.from(row.querySelectorAll(".qq-novelty")).some(node => seen(node) && node.textContent === "Only in this try")).map(row => row.querySelector(".qq-source-content")!.textContent!),
    list: () => Array.from(el().querySelectorAll<HTMLElement>(".qq-try-list:not([hidden]) li")),
    type: (text: string) => { const field = q<HTMLTextAreaElement>(".qq-try-words")!; field.focus(); field.value = text; field.dispatchEvent(new Event("input", { bubbles: true })); },
    enter: (repeat = false) => q(".qq-try-words")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true })),
    rule: (name: string, text: string) => { const field = q(`.setting-item[data-name="${name}"]`)!.querySelector<HTMLTextAreaElement>("textarea")!; field.value = text; field.dispatchEvent(new Event("input", { bubbles: true })); },
    act: (action: string, at = 0) => { const node = Array.from(el().querySelectorAll<HTMLElement>(`[data-qq-action="${action}"]`)).filter(seen)[at]; if (node && !node.closest("[inert]")) node.click(); return node !== undefined; },
    say: (text: string) => { const node = Array.from(el().querySelectorAll<HTMLElement>("button")).find(node => node.textContent === text && seen(node)); node?.click(); return node !== undefined; },
    answered: async (ms = 2500) => { for (const end = Date.now() + ms; Date.now() < end;) { await wait(10); if (/^\d|^This question|^Type a|^Write one/.test(q(".qq-try-status")!.textContent!)) { await settle(); return; } } throw new Error(`no answer: ${q(".qq-try-status")!.textContent}`); },
  };
}
