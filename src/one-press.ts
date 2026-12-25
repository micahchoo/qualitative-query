/** What a press acts on. Links in the text of a passage too: Obsidian opens them. */
const CONTROL = "button, a, summary, .clickable-icon";
/** The second half of a double press comes within this time, and strays this far, in CSS pixels. A double tap strays most. */
const DOUBLE_MS = 400, SAME_SPOT = 16;
/** The system can allow a slower double click, and says so in the event. We listen this long. */
const SLOW_DOUBLE_MS = 1000;
/** On a control that is made for many presses, quick ones act this often. */
const PACE_MS = 500;
/** Longer than the gap in a double press, shorter than it takes to read what arrived and mean to press it. */
const ARRIVAL_MS = 400;
/** A key that is held repeats much faster than this. After such a silence it was released, though nobody told us. */
const SILENT_MS = 2000;

export interface Spot { x: number; y: number; at: number }
/** Is this the same spot, less than `within` ago? */
export const near = (spot: Spot | undefined, { clientX: x, clientY: y }: MouseEvent, within: number): boolean => {
  const since = spot && performance.now() - spot.at;
  return since !== undefined && since >= 0 && since < within && Math.hypot(spot!.x - x, spot!.y - y) <= SAME_SPOT;
};
const drop = (event: Event): void => { event.preventDefault(); event.stopImmediatePropagation(); };
const isPressKey = ({ key }: KeyboardEvent): boolean => key === "Enter" || key === " ";

/**
 * What the hand did last in one window.
 *
 * It listens on the window and not on the control, because a press can take its control away: the list moves up, or a
 * note opens in its place. The second click then met whatever came there, and a held Enter wrote lines in the note
 * that it had opened. It listens only for a moment after a press, and ends by itself, so nothing has to stop it.
 */
class Hand {
  private press?: Spot & { paced: boolean };
  private key?: { name: string; at: number };
  private listening = false;
  constructor(private readonly win: Window) {}

  /** `paced`: made for many presses, so quick ones are slowed down, not ignored until the hand rests. */
  pressed({ clientX: x, clientY: y }: MouseEvent, paced: boolean): void { this.press = { x, y, at: performance.now(), paced }; this.listen(); }
  holds({ key }: KeyboardEvent): void { this.key = { name: key, at: performance.now() }; this.listen(); }

  private readonly onMouse = (event: MouseEvent): void => {
    const { press } = this;
    if (!press || !event.detail) return; // From the keyboard, a screen reader or a program.
    if (!near(press, event, press.paced ? PACE_MS : event.detail > 1 ? SLOW_DOUBLE_MS : DOUBLE_MS)) return;
    if (!press.paced && event.type === "click") press.at = performance.now();
    drop(event);
  };
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== this.key?.name) return;
    // A first press and not a repeat: it was released, and we did not see it.
    if (event.type === "keyup" || !event.repeat || performance.now() - this.key.at > SILENT_MS) { this.key = undefined; return; }
    this.key.at = performance.now();
    drop(event);
  };
  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    for (const type of ["mousedown", "click", "auxclick", "dblclick"] as const) this.win.addEventListener(type, this.onMouse, true);
    for (const type of ["keydown", "keyup"] as const) this.win.addEventListener(type, this.onKey, true);
    this.rest();
  }
  private rest(): void {
    this.win.setTimeout(() => {
      const now = performance.now();
      if (this.press && now - this.press.at >= SLOW_DOUBLE_MS) this.press = undefined;
      if (this.key && now - this.key.at > SILENT_MS) this.key = undefined;
      if (this.press || this.key) { this.rest(); return; }
      this.listening = false;
      for (const type of ["mousedown", "click", "auxclick", "dblclick"] as const) this.win.removeEventListener(type, this.onMouse, true);
      for (const type of ["keydown", "keyup"] as const) this.win.removeEventListener(type, this.onKey, true);
    }, DOUBLE_MS);
  }
}
const hands = new WeakMap<Window, Hand>();

/**
 * From now on, one press on a control in `root` acts once: the second half of a double press, and the repeats of a
 * held key, do nothing, there or in what the press opened. Two slow presses are two. Returns the way to stop.
 * `untimely` refuses a press for a reason of its own; `paced` names the controls that are made for many presses.
 */
export function onePress(root: HTMLElement, { untimely, paced }: { untimely?: (event: MouseEvent, control: HTMLElement) => boolean; paced?: (control: HTMLElement) => boolean } = {}): () => void {
  const hand = (): Hand | undefined => {
    const win = root.ownerDocument.defaultView;
    if (win && !hands.has(win)) hands.set(win, new Hand(win));
    return win ? hands.get(win) : undefined;
  };
  const control = (event: Event, which = CONTROL) => (event.target as HTMLElement).closest?.<HTMLElement>(which) ?? undefined;
  /** The keys that went down in here. */
  const own = new Set<string>();
  const click = (event: MouseEvent): void => {
    const pressed = control(event);
    if (!pressed || !event.detail || (event.type === "auxclick" && event.button !== 1)) return;
    if (untimely?.(event, pressed)) { drop(event); return; }
    hand()?.pressed(event, paced?.(pressed) ?? false);
  };
  const keydown = (event: KeyboardEvent): void => {
    if (!isPressKey(event)) return;
    // Held since before the focus came here, or on a control that it reached meanwhile: nobody pressed that.
    if (event.repeat) { if (!own.has(event.key) || control(event)) drop(event); return; }
    own.add(event.key);
    if (control(event, event.key === "Enter" ? `${CONTROL}, input` : CONTROL)) hand()?.holds(event);
  };
  const leave = (event: FocusEvent): void => { if (!root.contains(event.relatedTarget as Node | null)) own.clear(); };
  root.addEventListener("click", click, true); root.addEventListener("auxclick", click, true);
  root.addEventListener("keydown", keydown, true); root.addEventListener("focusout", leave, true);
  return () => {
    root.removeEventListener("click", click, true); root.removeEventListener("auxclick", click, true);
    root.removeEventListener("keydown", keydown, true); root.removeEventListener("focusout", leave, true);
  };
}

/** Where each control of a list stood on the screen, and since when. A press just after one arrived was meant for what stood there before. */
export class Arrivals {
  private readonly cameAt = new Map<string, number>();
  private last?: { origin: DOMRect; places: Map<string, DOMRect> };
  /** `within`: the part of `root` whose controls are watched. What the rest of `root` moves, moved. */
  constructor(private readonly root: HTMLElement, private readonly within = root) {}

  /** Do this, and see what it moved. */
  during(change: () => void): void {
    const { places } = this.look();
    change();
    this.compare(places, 0, 0);
  }
  /** Something changed its size by itself, such as a picture that arrived. What the reader scrolled is no arrival. */
  resized(): void {
    const before = this.last;
    if (!before) return;
    const { x, y } = this.root.getBoundingClientRect();
    this.compare(before.places, x - before.origin.x, y - before.origin.y);
  }
  justCame(control: HTMLElement): boolean {
    const name = [...this.named()].find(([, el]) => el === control)?.[0], at = name === undefined ? undefined : this.cameAt.get(name);
    return at !== undefined && performance.now() - at < ARRIVAL_MS;
  }

  private compare(before: ReadonlyMap<string, DOMRect>, dx: number, dy: number): void {
    const now = performance.now();
    this.last = this.look();
    for (const [name, at] of this.cameAt) if (now - at >= ARRIVAL_MS) this.cameAt.delete(name);
    for (const [name, { x, y }] of this.last.places) {
      const was = before.get(name);
      if (!was || Math.hypot(was.x + dx - x, was.y + dy - y) > SAME_SPOT) this.cameAt.set(name, now);
    }
  }
  private look(): { origin: DOMRect; places: Map<string, DOMRect> } {
    const places = new Map<string, DOMRect>();
    for (const [name, el] of this.named()) { const place = el.getBoundingClientRect(); if (place.width || place.height) places.set(name, place); }
    return { origin: this.root.getBoundingClientRect(), places };
  }
  /** A passage and an action, not an element: a passage that is drawn again is the same one. */
  private *named(): Generator<[string, HTMLElement]> {
    const count = new Map<string, number>();
    for (const el of Array.from(this.within.querySelectorAll<HTMLElement>(CONTROL))) {
      const row = el.closest<HTMLElement>("[data-qq-row], [data-qq-undo]")?.dataset;
      const name = `${row?.qqRow ?? ""}\u0000${row?.qqUndo ?? ""}\u0000${el.dataset.qqAction ?? (el.tagName === "SUMMARY" ? "" : el.textContent)}`, nth = count.get(name) ?? 0;
      count.set(name, nth + 1);
      yield [`${name}\u0000${nth}`, el];
    }
  }
}
