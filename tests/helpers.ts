import { QueryEngine } from "../src/engine";
import { keywordRetrieval } from "../src/retrieval";

type Args = ConstructorParameters<typeof QueryEngine>;
export const JEV = { model: "jev-1.13.0", batchSize: 1 };

/** For tests that are not about private notes. */
export const nothingPrivate = { question: async () => undefined, passage: () => undefined };
export const allGoes = { closed: async () => undefined, kept: () => undefined, inScope: () => true };
/** For tests whose questions look in the whole vault. */
const noScope = { look: () => { throw new Error("This test gave no scopes."); } };

/**
 * An engine on the shipped keyword retrieval. Retrieval is a required argument of the
 * engine, so every test crosses the seam production crosses; a test that wants a fixed
 * candidate list passes its own.
 */
export function engine(jev: Args[0], getBlocks: Args[1], getSourceBlocks: Args[3] = () => [], namespace: Args[4] = "", cache?: Args[5], retrieve: Args[2] = keywordRetrieval, checks: Args[6] = { answers: new Map(), underWay: new Map(), refused: new Map() }, privacy: Args[7] = nothingPrivate, scopes: Args[8] = noScope): QueryEngine {
  return new QueryEngine(jev, getBlocks, retrieve, getSourceBlocks, namespace, cache, checks, privacy, scopes);
}
