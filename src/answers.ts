import type { App } from "obsidian";
import type { QueryEngine } from "./engine";
import type { VaultIndex } from "./indexer";
import { applyChoices, placedIds, readChoices, type Choices, type Review } from "./manual-selection";
import { expandBlock } from "./markdown";
import type { Asker } from "./private-notes";
import { parseQuery, resolveContext } from "./query";
import { visibleSelection, type Expansion, type ShownPassage } from "./selection";
import type { Settings } from "./settings";
import type { Origin } from "./origins";
import type { QueryResult, QuerySpec } from "./types";

export interface AnswerHost { app: App; settings: Settings; index: VaultIndex; engine: QueryEngine }
/** A question as it stands in a note, or as it would. */
export interface Asked { readonly path: string; readonly text: string; readonly block: string | undefined; readonly from?: Origin }
export interface Answer { spec: QuerySpec; base: QueryResult; review: Review; shown: ShownPassage[] }

/** What a question shows, with the choices in its note. The screen, a try, a save and a saved selection all read it here. It sends nothing. */
export class Answers {
  constructor(private readonly host: AnswerHost) {}

  read({ path, text, block, from }: Asked): { spec: QuerySpec; asker: Asker } {
    const spec = parseQuery(path, text, this.host.settings.queryFolder, block);
    spec.contextPaths = [...resolveContext(this.host.app, { path }, spec.contextPaths)];
    return { spec, asker: { path, text, from } };
  }

  async search(spec: QuerySpec, choices: Choices, asker: Asker, signal: AbortSignal): Promise<QueryResult> {
    const { index, engine, settings } = this.host, placed = await placedIds(choices, path => index.blocksForPath(path));
    return engine.run(spec, settings.candidateLimit, settings.resultLimit, spec.threshold ?? settings.threshold, signal, placed, asker);
  }

  /** What is saved is what is shown: one Selection, read by the panel and the save alike. */
  async compose(base: QueryResult, spec: QuerySpec, choices: Choices): Promise<Pick<Answer, "review" | "shown">> {
    const { index } = this.host, review = await applyChoices(choices, base, path => index.blocksForPath(path), index.unreadable);
    return { review, shown: visibleSelection(review.result.judgements, spec.adjacent ?? 0, this.expand) };
  }

  /** `wide`: in the whole vault, whatever the note says. */
  async to(asked: Asked, signal: AbortSignal, wide = false): Promise<Answer> {
    await this.host.index.whenReady();
    const { spec, asker } = this.read(asked);
    if (wide) spec.scope = undefined;
    const choices = readChoices(asked.text, spec), base = await this.search(spec, choices, asker, signal);
    if (base.status === "error") throw new Error(base.error);
    return { spec, base, ...await this.compose(base, spec, choices) };
  }

  readonly expand: Expansion = (candidate, adjacent) => expandBlock(candidate, this.host.index.blocksForPath(candidate.path), adjacent);
}
