import { ownIds } from "./edited";
import { shownWords } from "./shown-words";
import type { Block } from "./types";

/**
 * Numbers that stand for words: equal words have equal numbers, and a number does not give its words back. A person who
 * already guesses the words can check the guess, but only with the seed, which is another one in each vault on each device.
 *
 * Quick, because one press on “Mark as read” takes the number of every passage in the vault. SHA-256 there waits once
 * for each passage.
 */
export class Fingerprints {
  /** Blocks are replaced, never edited, when their note changes. */
  private readonly known = new WeakMap<Block, { all: number; own: number }>();
  constructor(private readonly seed: number) {}

  /** The words that are drawn for a passage, without its block ID, its place and its headings. Of a list item, also the lines above it. */
  passage(block: Block): number { return this.both(block).all; }
  /** The same without the lines above it. */
  own(block: Block): number { return this.both(block).own; }
  private both(block: Block): { all: number; own: number } {
    let value = this.known.get(block);
    if (!value) { const { all, own } = shownWords(block), number = this.text(own); this.known.set(block, value = { all: all === own ? number : this.text(all), own: number }); }
    return value;
  }
  /** The block ID of each passage of a note, 0 where there is none. */
  ids(note: readonly Block[]): number[] { return ownIds(note).map(id => id ? this.text(`^${id}`) : 0); }

  /** 53 bits, never 0. Two rounds of multiplication and mixing (cyrb53, public domain). */
  text(value: string): number {
    let a = 0xdeadbeef ^ this.seed, b = 0x41c6ce57 ^ this.seed;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return 4294967296 * (2097151 & b) + (a >>> 0) || 1;
  }
}
