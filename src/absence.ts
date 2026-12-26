import type { Answer } from "./answers";
import type { VaultIndex } from "./indexer";
import type { Block } from "./types";

/**
 * Why a question does not show a passage. `shown`: it shows the words in a passage with other lines. `nearby`: it shows
 * them as text near another passage. `below`: the score is under the minimum. `limit`: others come first. `window`: more
 * notes matched than a question takes, so nobody knows whether this one did. `unknown`: the index is a moment behind the note.
 */
export type Absence = "skipped" | "unread" | "unknown" | "place" | "removed" | "shown" | "nearby" | "below" | "limit" | "window" | "none";
/** What the question has of the passage: these lines, a longer passage around them, or a part of them. Of passages that share lines, a question keeps one. */
export type Extent = "same" | "wider" | "part";
export interface Missing { why: Absence; extent: Extent }

type Lines = Pick<Block, "path" | "lineStart" | "lineEnd">;
/** What `found` is of `block`. Undefined when they share no line. */
export function extentOf(found: Lines, block: Lines): Extent | undefined {
  if (found.path !== block.path || found.lineStart > block.lineEnd || found.lineEnd < block.lineStart) return undefined;
  if (found.lineStart === block.lineStart && found.lineEnd === block.lineEnd) return "same";
  return found.lineStart <= block.lineStart && found.lineEnd >= block.lineEnd ? "wider" : "part";
}
const EXTENTS: readonly Extent[] = ["same", "wider", "part"];

export function whyAbsent(block: Block, { base, review, shown }: Pick<Answer, "base" | "review" | "shown">, index: Pick<VaultIndex, "excludes" | "blocksForPath" | "unreadable">): Missing {
  const is = (why: Absence, extent: Extent = "same"): Missing => ({ why, extent });
  if (index.excludes(block.path)) return is("skipped");
  if (!index.blocksForPath(block.path).some(({ id, text }) => id === block.id && text === block.text)) return is(index.unreadable.includes(block.path) ? "unread" : "unknown");
  if (base.scope && !base.scope.notes.has(block.path)) return is("place");
  /** The nearest of these to the passage. */
  const nearest = <T>(all: readonly T[], blockOf: (one: T) => Lines | undefined): Extent | undefined => {
    let best = EXTENTS.length;
    for (const one of all) { const lines = blockOf(one), extent = lines && extentOf(lines, block); if (extent) best = Math.min(best, EXTENTS.indexOf(extent)); }
    return EXTENTS[best];
  };
  // A passage that a person took out stays out, also when the limit or the score would hide it now.
  const removed = nearest(review.removed, passage => passage.block), near = nearest(shown.flatMap(({ block }) => block.parts ?? [block]), part => part), within = nearest(shown, passage => passage.judgement.candidate);
  if (removed === "same") return is("removed");
  if (within) return is("shown", within);
  if (near && near !== "part") return is("nearby", near);
  const others = ([["removed", removed], ["below", nearest(base.belowThreshold ?? [], ({ candidate }) => candidate)], ["limit", nearest(base.beyondLimit ?? [], ({ candidate }) => candidate)]] as const);
  for (const extent of EXTENTS) for (const [why, has] of others) if (has === extent) return is(why, extent);
  if (near) return is("nearby", near);
  return is(base.stats?.truncated ? "window" : "none");
}

/** What a reader must know when some notes were not searched. */
export function unreadNote({ unreadable }: Pick<VaultIndex, "unreadable">): string[] {
  return unreadable.length ? [`${unreadable.length} of your notes could not be read, so passages of them can be missing here: ${unreadable.slice(0, 3).join(", ")}${unreadable.length > 3 ? " and more" : ""}.`] : [];
}
