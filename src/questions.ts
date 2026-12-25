import { TFile, type App } from "obsidian";
import type { Asked } from "./answers";
import type { VaultIndex } from "./indexer";
import { textName } from "./manual-selection";
import type { NoteTexts } from "./note-texts";
import { parseQuery, QUERY_FENCE } from "./query";
import { blocksIn } from "./saved-notes";
import type { Settings } from "./settings";
import { record } from "./validation";

/** Words in an open tab for trying. */
export interface OpenTry {
  /** The same one while its tab is open, whatever its words. */
  readonly key: string;
  readonly words: string;
  readonly asked: Asked;
  /** Change the choices about its passages. */
  write(update: (text: string) => string): void;
}
/** A question that a person can put beside another one: one of a note, or one that is only tried. */
export interface Question { words: string; asked: Asked; file?: TFile; tried?: OpenTry }
/**
 * Which question it is, without its words, so that Obsidian can keep it with a tab. `words` is a fingerprint. `nth`: a
 * note can ask the same twice, with other rules.
 */
export type QuestionRef = { path: string; words: string; nth: number } | { tried: string; words: string };

export interface QuestionsHost { app: App; settings: Settings; index: Pick<VaultIndex, "blocks" | "excludes">; texts: Pick<NoteTexts, "read">; openTries(): OpenTry[] }

const FENCES = new Set(["fence", "callout", "blockquote"]);

/** The questions of the vault, and those in the tabs for trying. */
export class Questions {
  constructor(private readonly host: QuestionsHost) {}

  /** All that can be chosen: first what is tried now, then the notes, the one that changed last first. */
  async all(): Promise<Question[]> {
    const { app, settings, index } = this.host, folder = settings.queryFolder.replace(/^\/+|\/+$/g, "");
    // The index has the notes outside the folder of questions, so only that folder is read here.
    const paths = new Set(index.blocks.flatMap(({ kind, text, path }) => FENCES.has(kind) && /(?:`{3}|~{3})(?:qualitative-query|qq)/.test(text) ? [path] : []));
    const files = app.vault.getMarkdownFiles().filter(({ path }) => paths.has(path) || (folder && path.startsWith(`${folder}/`))).sort((a, b) => b.stat.mtime - a.stat.mtime);
    const found = await Promise.all(files.map(file => this.of(file).catch(() => [])));
    return [...this.tried(), ...found.flat()];
  }

  /** The questions that a note asks. */
  async of(file: TFile): Promise<Question[]> {
    const { settings, texts } = this.host, text = (await texts.read(file)).at(-1)!, blocks = blocksIn(text);
    const asked = blocks.length ? blocks : file.path.startsWith(`${settings.queryFolder}/`) && !QUERY_FENCE.test(text) ? [undefined] : [];
    return asked.flatMap(block => { try { return [{ words: parseQuery(file.path, text, settings.queryFolder, block).question, file, asked: { path: file.path, text, block } }]; } catch { return []; } });
  }
  private tried(): Question[] { return this.host.openTries().map(tried => ({ words: tried.words, asked: tried.asked, tried })); }

  async refOf({ words, file, asked, tried }: Question): Promise<QuestionRef> {
    if (!file) return { tried: tried!.key, words: await textName(words) };
    const same = (await this.of(file)).filter(other => other.words === words);
    return { path: file.path, words: await textName(words), nth: Math.max(0, same.findIndex(other => other.asked.block === asked.block)) };
  }

  /** The question as it is asked now. Throws, with the reason, when nobody can tell which one it is. */
  async find(ref: QuestionRef): Promise<Question> {
    if ("tried" in ref) {
      const tried = this.tried(), names = await Promise.all(tried.map(({ words }) => textName(words)));
      // After a restart the tabs have other names, and the words are the same.
      const found = tried.find(({ tried }) => tried!.key === ref.tried) ?? tried[names.indexOf(ref.words)];
      if (!found) throw new Error("The words that you tried are not in an open tab now. Choose a question again.");
      return found;
    }
    const file = this.host.app.vault.getAbstractFileByPath(ref.path);
    if (!(file instanceof TFile)) throw new Error(`${ref.path} is not there now. Choose a question again.`);
    const all = await this.of(file), names = await Promise.all(all.map(({ words }) => textName(words))), same = all.filter((_question, i) => names[i] === ref.words);
    // Its words were edited. With one question in the note, it is still that one.
    const found = same[ref.nth] ?? same[0] ?? (all.length === 1 ? all[0] : undefined);
    if (!found) throw new Error(all.length ? `${ref.path} has more than one question, and none has the words that you chose. Choose a question again.` : `${ref.path} asks nothing that can be read now.`);
    return found;
  }
}

/** Obsidian keeps this between two starts, and a sync or a person can have changed it. */
export function readRef(value: unknown): QuestionRef | undefined {
  if (!record(value) || typeof value.words !== "string") return undefined;
  const { words, path, nth, tried } = value;
  if (typeof path === "string") return { path, words, nth: typeof nth === "number" && nth >= 0 ? Math.floor(nth) : 0 };
  return typeof tried === "string" ? { tried, words } : undefined;
}
