// @vitest-environment jsdom
import { expect, it } from "vitest";
import { OneInNote } from "../src/one-in-note";

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
function page() {
  const one = new OneInNote(), views = new Map<HTMLElement, object>();
  /** Obsidian draws this piece, beside the page. */
  const draw = () => { const el = document.createElement("div"); one.offer("page", el, () => { const view = {}; views.set(el, view); return view; }); return el; };
  const show = (el: HTMLElement) => { document.body.append(el); return el; };
  const takeAway = (el: HTMLElement) => { el.remove(); const view = views.get(el); views.delete(el); if (view) one.gone("page", view); };
  return { one, draw, show, takeAway, where: () => [...views.keys()] };
}

it("stands in the first piece of a page, and in no other", () => { const { draw, where } = page(), first = draw(); draw(); expect(where()).toEqual([first]); });
it("goes to the new pieces when a note is written anew, each time", async () => {
  const { draw, show, takeAway, where } = page(); let old = show(draw());
  for (let i = 0; i < 4; i++) { const next = draw(), more = draw(); show(next); show(more); takeAway(old); takeAway(more); await tick(); expect(where()).toEqual([next]); old = next; }
});
it("stays away when the page is closed", async () => {
  const { one, draw, show, takeAway, where } = page(), first = show(draw()); draw(); takeAway(first); await tick(); expect(where()).toEqual([]);
  const again = show(draw()), other = show(draw()); expect(where()).toEqual([again]); one.forget(); takeAway(again); await tick(); expect(where()).toEqual([]); other.remove();
});
