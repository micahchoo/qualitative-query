import { withoutBlockIds } from "./markdown";
import { modelText } from "./score-identity";
import type { Block } from "./types";

/** Texts kept of one passage: a note is saved about every two seconds while a person types. */
const MAX_BEFORE = 50;
/** Below this share of common text, a passage in the same place is taken for another one. */
const ALIKE = 0.5;
/** Changed passages compared with each other, at most. A larger rewrite is compared in order only. */
const MAX_COMPARED = 2_500;

/**
 * Find each passage of a note again after an edit, and write on it what it said before.
 *
 * A passage is known by, in this order: the same text; the same block ID; the same words under another heading or
 * list item; and, last, its place and its words together. The place is the same when the passage before or after it
 * is the same. Two passages that fit equally well are both left unknown: then the text is new, as it was before 0.5.0.
 */
export function recognize(old: readonly Block[], now: readonly Block[]): void {
  if (!old.length || !now.length) return;
  const from = now.map(() => -1), to = old.map(() => -1);
  const pair = (o: number, n: number) => { from[n] = o; to[o] = n; };
  const was = old.map(modelText), is = now.map(modelText);
  // From both ends first, so that of two equal passages the one that did not change stays itself.
  let head = 0, tail = 0;
  while (head < Math.min(old.length, now.length) && was[head] === is[head]) { pair(head, head); head++; }
  while (tail < Math.min(old.length, now.length) - head && was[old.length - 1 - tail] === is[now.length - 1 - tail]) { tail++; pair(old.length - tail, now.length - tail); }
  if (from.includes(-1)) {
    sameName(was, is);
    sameName(ownIds(old), ownIds(now), true);
    const [words, before] = [now.map(plain), old.map(plain)];
    sameName(before, words);
    samePlace(before, words);
  }
  now.forEach((block, n) => {
    const known = old[from[n]];
    if (!known) return;
    const before = was[from[n]] === is[n] ? known.before : [{ ...known, before: undefined }, ...known.before ?? []];
    // The oldest is kept: it is the one Jev has most likely read.
    if (before) block.before = before.length > MAX_BEFORE ? [...before.slice(0, MAX_BEFORE - 1), before[before.length - 1]] : before;
  });

  /** Those not found yet that have the same name, in order. With `once`, only names that stand once in each. */
  function sameName(before: string[], after: string[], once = false): void {
    const waiting = new Map<string, number[]>();
    // From the end, so that `pop` gives the first one.
    for (let o = before.length - 1; o >= 0; o--) if (before[o] && to[o] < 0) { const same = waiting.get(before[o]); if (same) same.push(o); else waiting.set(before[o], [o]); }
    const count = new Map<string, number>();
    if (once) for (const name of after) count.set(name, (count.get(name) ?? 0) + 1);
    after.forEach((name, n) => {
      const found = from[n] < 0 && name ? waiting.get(name) : undefined;
      if (found?.length && (!once || (found.length === 1 && count.get(name) === 1))) pair(found.pop()!, n);
    });
  }

  function samePlace(before: string[], after: string[]): void {
    const lost = before.flatMap((_, o) => to[o] < 0 ? [o] : []), fresh = after.flatMap((_, n) => from[n] < 0 ? [n] : []);
    if (!lost.length || !fresh.length) return;
    // Where each stands: the known passage before it and the one after it, both by their number in the note as it is now.
    const around = (known: number[], number: (index: number) => number) => {
      const above: number[] = [], below: number[] = [];
      for (let i = 0, last = -1; i < known.length; i++) { above[i] = last; if (known[i] >= 0) last = number(i); }
      for (let i = known.length - 1, next = -2; i >= 0; i--) { below[i] = next; if (known[i] >= 0) next = number(i); }
      return { above, below };
    };
    const there = around(to, o => to[o]), here = around(from, n => n);
    const fits = (o: number, n: number) => old[o].kind === now[n].kind && (there.above[o] === here.above[n] || there.below[o] === here.below[n]) ? likeness(before[o], after[n]) : 0;
    if (lost.length * fresh.length > MAX_COMPARED) {
      if (lost.length === fresh.length) lost.forEach((o, i) => { if (fits(o, fresh[i]) >= ALIKE) pair(o, fresh[i]); });
      return;
    }
    const pairs = lost.flatMap((o, i) => fresh.map((n, j) => ({ o, n, like: fits(o, n), apart: Math.abs(i - j) }))).filter(({ like }) => like >= ALIKE).sort((a, b) => b.like - a.like || a.apart - b.apart);
    const unclear = new Set<number>();
    for (const { o, n, like } of pairs) {
      if (to[o] >= 0 || from[n] >= 0 || unclear.has(n)) continue;
      // As many before as after: the order decides between equals. Otherwise nothing does.
      const rivals = lost.length === fresh.length ? [] : pairs.filter(other => other.like === like && (other.n === n) !== (other.o === o) && to[other.o] < 0 && from[other.n] < 0);
      if (rivals.length) { unclear.add(n); for (const other of rivals) unclear.add(other.n); } else pair(o, n);
    }
  }
}

const plain = (block: Block): string => withoutBlockIds(block.text).trim();
const idAtEnd = /(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/;
/** The block ID of each passage: in its first line for a list, in its last line for a paragraph, else on a line of its own below. */
export function ownIds(blocks: readonly Block[]): string[] {
  return blocks.map(({ kind, text }, i) => {
    if (!plain(blocks[i])) return ""; // Only an ID: that of the passage above.
    const line = kind === "list" ? text.split("\n", 1)[0] : kind === "paragraph" ? text.slice(text.lastIndexOf("\n") + 1) : /^\^[A-Za-z0-9-]+\s*$/.test(blocks[i + 1]?.text ?? "") ? blocks[i + 1].text : "";
    return idAtEnd.exec(line.trimEnd())?.[1] ?? "";
  });
}

/** From 0 to 1: how much of two texts is the same. One edit leaves the start and the end; several leave most words. */
function likeness(a: string, b: string): number {
  const longest = Math.max(a.length, b.length), shortest = Math.min(a.length, b.length);
  let start = 0, end = 0;
  while (start < shortest && a[start] === b[start]) start++;
  while (end < shortest - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const left = new Map<string, number>(), split = (text: string) => text.toLocaleLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const before = split(a), after = split(b);
  for (const word of before) left.set(word, (left.get(word) ?? 0) + 1);
  let common = 0;
  for (const word of after) { const count = left.get(word) ?? 0; if (count) { common++; left.set(word, count - 1); } }
  return Math.max(longest ? (start + end) / longest : 0, before.length + after.length ? 2 * common / (before.length + after.length) : 0);
}
