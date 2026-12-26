import type { Block, Candidate, Judgement } from "./types";

/** Widen a passage to its neighbours; `adjacent` is how many on each side. */
export type Expansion = (candidate: Candidate, adjacent: number) => Block;

/** One passage of the Selection as the reader sees it: the judgement, the block drawn for it, and what it hides. */
export interface ShownPassage { judgement: Judgement; block: Block; covers: Judgement[] }

const partsOf = (block: Block): readonly Block[] => block.parts ?? [block];
/** Whether all words of `narrow` stand in `wide`. From one list to the next, nearby text passes over what is between them. */
const covers = (wide: Block, narrow: Block): boolean => partsOf(narrow).every(part => partsOf(wide).some(whole => whole.path === part.path && whole.lineStart <= part.lineStart && whole.lineEnd >= part.lineEnd));

/** The reader's order where they set one, then the automatic order. Array sort is stable, so ties keep their rank. */
export function byPlace(a: Judgement, b: Judgement): number {
  if (a.place === undefined || b.place === undefined) return Number(a.place === undefined) - Number(b.place === undefined);
  return a.place - b.place;
}

/**
 * The Selection: the passages after the reader's choices, in the order they are shown.
 *
 * Rendering and saving both read this, so a Saved selection holds exactly what was shown.
 * Until 2026-09-21 rendering applied the rule and saving did not, so a saved note could
 * embed a passage the reader never saw.
 *
 * 1. A removed passage is out, and hides nothing.
 * 2. A passage is dropped when a higher-ranked one on the same note already covers its range,
 *    once both are widened.
 * 3. A passage the reader chose is never dropped: one included by hand, or one they saw when
 *    they set an order. If another covers it, it is drawn with its own words only.
 * 4. A match newer than the order drops nothing that has a place. If its nearby text would
 *    repeat a placed passage, it too is drawn with its own words only.
 * 5. The order applies last. Covering is decided by rank, not by position, so moving a
 *    passage never makes another appear or vanish.
 *
 * Only nearby text can repeat. A save embeds each passage's own lines, and the engine judges
 * one of two passages that share lines, so rules 3 and 4 give a save nothing that overlaps.
 */
export function visibleSelection(judgements: readonly Judgement[], adjacent: number, expand?: Expansion): ShownPassage[] {
  const shown: ShownPassage[] = [], rank = new Map(judgements.map((judgement, index) => [judgement, index]));
  const ordered = judgements.some(judgement => judgement.place !== undefined);
  const isNew = (judgement: Judgement) => ordered && judgement.place === undefined && !judgement.manuallyIncluded;
  for (const judgement of [...judgements].sort((a, b) => Number(isNew(a)) - Number(isNew(b)))) {
    if (judgement.removed) continue;
    const original = judgement.candidate;
    let block = adjacent && expand ? expand(original, adjacent) : original;
    const cover = shown.find(({ block: earlier }) => covers(earlier, block));
    const chosen = judgement.manuallyIncluded || (judgement.place !== undefined && !judgement.under);
    const outranks = cover && isNew(judgement) && rank.get(judgement)! < rank.get(cover.judgement)!;
    if (cover && !chosen && !outranks) { cover.covers.push(judgement); continue; }
    if (cover || (isNew(judgement) && shown.some(earlier => !isNew(earlier.judgement) && covers(block, earlier.judgement.candidate)))) block = original;
    shown.push({ judgement, block, covers: [] });
  }
  return shown.sort((a, b) => byPlace(a.judgement, b.judgement));
}
