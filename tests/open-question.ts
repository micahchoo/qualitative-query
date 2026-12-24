import "fake-indexeddb/auto";
import { TFile, TFolder, type App } from "obsidian";
import { QueryView, type QueryViewHost } from "../src/query-view";
import { recognize } from "../src/edited";
import { parseMarkdown } from "../src/markdown";
import { DEFAULT_SETTINGS } from "../src/settings";
import { Checks } from "../src/check";
import { JevClient } from "../src/jev";
import { PrivateNotes } from "../src/private-notes";
import { sameQuestion, Scopes } from "../src/scope";
import { contextNow, readContextBlocks } from "../src/context";
import type { ScoreCache } from "../src/score-cache";
import { resultScore, transport } from "./wire";
import { engine } from "./helpers";
import { Fingerprints } from "../src/fingerprints";
import { ReadMarks } from "../src/read-marks";
import { DeviceReadStore } from "../src/read-store";
import { installObsidianDom } from "./dom";

installObsidianDom();
export const QUERY = "Queries/Solitude.md";
const makeFile = (path: string): TFile => new (TFile as unknown as new (path: string) => TFile)(path);
export const FENCE = "question: What is solitude?\nmode: generic\nthreshold: 0.5";
export const settle = async () => { for (let turn = 0; turn < 40; turn++) await new Promise(resolve => setTimeout(resolve)); };

/** Scores of an earlier session, for every passage. */
const scored = { get: async () => undefined, set: async () => {}, getMany: async (keys: string[]) => new Map(keys.flatMap(key => { const { passage } = JSON.parse(key); return passage === undefined ? [] : [[key, { score: resultScore(passage), contribution: "other" as const, scores: {} }] as const]; })) };

/** A vault and one open question. Every passage has a score already, by the number in it, unless a test brings its own `cache`. */
export function open(notes: Record<string, string>, { jev = true, fence = FENCE, client = (jev ? new JevClient("lab", "jev-1.13.0", 1, transport) : null) as JevClient | null, cache = scored as unknown as ScoreCache, device = crypto.randomUUID() as string } = {}) {
  const contents = new Map(Object.entries({ [QUERY]: "# Solitude\n", ...notes }));
  const files = new Map([...contents.keys()].map(path => [path, makeFile(path)]));
  let hold: Promise<void> | undefined, fault: Error | undefined;
  const process = async (file: TFile, update: (text: string) => string) => {
    await hold;
    if (fault) throw fault;
    contents.set(file.path, update(contents.get(file.path)!)); touched(file.path);
  };
  const read = async (file: TFile) => contents.get(file.path)!;
  const created: string[] = [];
  const makeFolder = (path: string) => new (TFolder as unknown as new (path: string) => TFolder)(path);
  const folders = () => [...new Set([...contents.keys()].flatMap(path => path.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"))))];
  /** What Obsidian has read of each note: `[]` between square brackets are not lists here, only words. */
  const lagging = new Map<string, string>();
  const cacheOf = (file: TFile) => {
    const text = lagging.get(file.path) ?? contents.get(file.path)!, head = /^---\n([^]*?)\n---\n/.exec(text)?.[1];
    return { blocks: Object.fromEntries([...text.matchAll(/\^(\S+)$/gm)].map(match => [match[1], {}])), tags: [...text.matchAll(/(?:^|\s)(#[^\s#]+)/g)].map(match => ({ tag: match[1] })),
      ...(head ? { frontmatter: Object.fromEntries(head.split("\n").map(line => [line.split(":")[0], line.slice(line.indexOf(":") + 1).trim()])) } : {}) };
  };
  const app = {
    vault: { getMarkdownFiles: () => [...files.values()], getAllLoadedFiles: () => [...files.values(), ...folders().map(makeFolder)], getAbstractFileByPath: (path: string) => files.get(path) ?? (path === "Baked queries" ? {} : folders().includes(path) ? makeFolder(path) : null), read, cachedRead: read, process,
      create: async (path: string, text: string) => { created.push(text); contents.set(path, text); const file = makeFile(path); files.set(path, file); return file; } },
    metadataCache: { getFirstLinkpathDest: (path: string) => files.get(path) ?? null, getFileCache: cacheOf, on: () => ({}), offref() {} },
    fileManager: { generateMarkdownLink: (file: TFile, _from: string, id: string) => `[[${file.path}${id}]]` },
    workspace: { getLeaf: () => ({ openFile: async () => {} }) },
  } as unknown as App;
  const parsed = new Map<string, { text: string; blocks: ReturnType<typeof parseMarkdown> }>();
  const blocksForPath = (path: string) => {
    const text = contents.get(path) ?? "";
    if (parsed.get(path)?.text !== text) { const blocks = parseMarkdown(path, text); recognize(parsed.get(path)?.blocks ?? [], blocks); parsed.set(path, { text, blocks }); }
    return parsed.get(path)!.blocks;
  };
  const sources = () => [...contents.keys()].filter(path => path.startsWith("Notes/")).flatMap(blocksForPath);
  const views = new Set<QueryView>();
  /** Words typed in an open editor and not saved yet, by path. */
  const unsaved = new Map<string, string>(), texts = { read: async (file: TFile) => [contents.get(file.path)!, ...unsaved.has(file.path) ? [unsaved.get(file.path)!] : []], unsaved: (path: string) => unsaved.get(path) };
  const privacy = new PrivateNotes(app, texts);
  const scopes = new Scopes(app, path => !path.startsWith("Notes/"));
  /** As the plugin does when Obsidian says that a note changed. */
  const touched = (path: string) => { privacy.changed(path); checks.revision++; };
  const checks: Checks = new Checks({
    closed: offer => privacy.offer(offer, [...views].filter(view => view.question === offer.question).map(view => view.path)),
    kept: ({ path, text }, texts) => privacy.passage(path, text, texts),
    asked: () => Promise.all([...views].map(view => view.asked())),
    context: paths => contextNow(app, paths, texts), inScope: ({ scope }, path, texts) => !scope || scopes.holds(scope, path, texts),
    note: async path => { const file = files.get(path); return file && texts.read(file); }, save: (key, score) => cache.set(key, score),
  }, question => { for (const view of views) if (view.question && sameQuestion(view.question, question)) view.checkChanged(); }, async () => {});
  checks.use(client);
  const host: QueryViewHost = {
    app, settings: { ...DEFAULT_SETTINGS }, marks: new ReadMarks(new DeviceReadStore(device), new Fingerprints(7)), client, texts, stopped: false, views, autoViews: new Map(), checks, scopes,
    index: { whenReady: async () => {}, blocksForPath, unreadable: [], skipped: ["Queries"], get blocks() { return sources(); } } as unknown as QueryViewHost["index"],
    engine: engine(client, sources, path => readContextBlocks(app, path), "", cache, undefined, checks, privacy, scopes), readAgain: async () => {},
    keepPrivate: async path => { await privacy.mark(files.get(path)!, update => process(files.get(path)!, update)); await (view.invalidate(), view.refresh()); return "marked"; },
    writeChoices: (file, update) => process(file, update),
  };
  const mount = (source = fence) => { const el = document.body.appendChild(document.createElement("div")); const view = new QueryView(host, el, QUERY, source); view.load(); return { view, el }; };
  const { view, el } = mount();
  const rows = () => Array.from(el.querySelectorAll<HTMLElement>(".qq-result")).filter(row => !row.closest(".qq-below"));
  const press = (passage: string, action: string) => rows().find(row => row.textContent!.includes(passage))!.querySelector<HTMLElement>(`[data-qq-action="${action}"]`)!;
  const button = (text: string) => Array.from(el.querySelectorAll<HTMLElement>("button")).find(value => value.textContent === text && !value.closest("[hidden], .qq-held"));
  return {
    /** From now on Obsidian does not read this note again. */
    lag: (path: string) => { lagging.set(path, contents.get(path)!); },
    view, el, host, contents, unsaved, files, checks, scopes, created, mount, rows, press, button,
    words: () => rows().map(row => row.querySelector(".qq-source-content")!.textContent!.replace(/ solitude.*/, "")),
    removed: () => Array.from(el.querySelectorAll(".qq-removed:not([hidden]) .qq-removed-passage")).map(row => row.textContent!),
    note: () => contents.get(QUERY)!,
    holdWrites: () => { let release!: () => void; hold = new Promise(resolve => { release = resolve; }); return () => { hold = undefined; release(); }; },
    failWrites: (error?: Error) => { fault = error; },
    /** A note changed on disk. The question follows, as the plugin makes it. */
    edit: (path: string, text: string) => { contents.set(path, text); if (!files.has(path)) files.set(path, makeFile(path)); touched(path); view.invalidate(); return view.refresh(); },
    touched,
    refresh: async () => { view.invalidate(); await view.refresh(); },
  };
}
