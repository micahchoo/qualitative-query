/** One place in a page where the thing can stand, and how to put it there. */
interface Place { el: HTMLElement; put: () => void }
interface Held { owner: object; others: Place[] }
/** So many places are remembered. A note that is written anew has its new pieces among the last ones. */
const PLACES = 40;

/**
 * Things that stand once in a page, in the first piece of it that Obsidian draws.
 *
 * Obsidian draws a page in pieces. When a note is written anew, it first draws the new pieces and then takes the old ones
 * away. So the new pieces came while the thing stood in an old one, and were passed by, and after that the page had none.
 * Now the pieces that were passed by are remembered, and when the thing goes, the first one that is on the page gets it.
 */
export class OneInNote {
  private readonly held = new Map<string, Held>();

  /** `make` puts it in `el`, now or later, and gives what `gone` names. */
  offer(key: string, el: HTMLElement, make: () => object): void {
    const held = this.held.get(key);
    if (!held) { this.put(key, el, make, []); return; }
    held.others.push({ el, put: () => { this.put(key, el, make, held.others.filter(other => other.el !== el)); } });
    if (held.others.length > PLACES) held.others.shift();
  }
  /** Its piece of the page was taken away. */
  gone(key: string, owner: object): void {
    const held = this.held.get(key);
    if (held?.owner !== owner) return;
    this.held.delete(key);
    // Obsidian is changing the page at this moment.
    window.setTimeout(() => { if (!this.held.has(key)) held.others.find(({ el }) => el.isConnected)?.put(); }, 0);
  }
  /** Nothing is put anywhere from now on. */
  forget(): void { for (const held of this.held.values()) held.others.length = 0; this.held.clear(); }

  private put(key: string, el: HTMLElement, make: () => object, others: Place[]): void {
    const held: Held = { owner: this, others };
    this.held.set(key, held);
    held.owner = make();
  }
}
