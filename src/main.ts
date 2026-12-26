import { Checks } from "./check";
import { contextNow, readContextBlocks } from "./context";
import { parseObject, record } from "./validation";
declare const EMBEDDING_WORKER_SOURCE: string;
import { QueryBuilder } from "./builder";
import { BAKED_FOLDER } from "./bake";
import { RefreshDialog } from "./refresh-dialog";
import { isSaved } from "./saved-note";
import { Fingerprints } from "./fingerprints";
import { NoteTexts } from "./note-texts";
import { OneInNote } from "./one-in-note";
import { onePress } from "./one-press";
import { insertInNote, openEditors, openInFront, panesSay } from "./open-note";
import { LastingChoices } from "./lasting-choices";
import { notesOf, selectedIn, selectionOf } from "./selected-words";
import { PrivateNotes } from "./private-notes";
import { askedKey, Scopes } from "./scope";
import { MarkdownView, Notice, Plugin, TFile, TFolder, type MarkdownPostProcessorContext, type TAbstractFile } from "obsidian";
import { EmbeddingIndex } from "./embeddings";
import { downloadEmbeddings } from "./embedding-assets";
import { LocalRetrieval } from "./retrieval";
import { ReadMarks } from "./read-marks";
import { DeviceReadStore } from "./read-store";
import { ScoreCache } from "./score-cache";
import { VaultIndex } from "./indexer";
import { isPassage } from "./query";
import { JevClient } from "./jev";
import { QueryEngine } from "./engine";
import { QueryView } from "./query-view";
import { TypingPause } from "./typing-pause";
import { DEFAULT_SETTINGS, SettingsTab, normalizeSettings, type Settings } from "./settings";
import { scoreNamespace } from "./score-identity";
import { LONGEST, sentenceFrom } from "./against";
import { choicesFor } from "./manual-selection";
import { AGAINST, isBlank, newWording, specOf, wordingOf } from "./wording";
import { againstStateOf, renamedIn, stateOf, type ClosedTries, type TriesState } from "./tries";
import { closedNotice, TRY_VIEW, TryView } from "./try-view";
import { PAIR_VIEW, PairView } from "./pair-view";
import { SEE_UNTOUCHED, UNTOUCHED_VIEW, UntouchedView } from "./untouched-view";
import type { Place } from "./untouched";
import { Questions, type OpenTry, type Question } from "./questions";
import type { Block, QuerySpec } from "./types";

/** Where this device keeps the name of the database with what was marked as read. */
const MARKS = "qualitative-query-read-id";
const MAX_CLOSED = 10;
const AGAINST_SENTENCE = "Find what argues against a sentence";
const SEE_CHANGES = "See what would change in this saved selection";

export default class QualitativeQueryPlugin extends Plugin {
  settings: Settings = { ...DEFAULT_SETTINGS };
  index!: VaultIndex;
  engine!: QueryEngine;
  marks!: ReadMarks;
  client: JevClient | null = null;
  readonly texts = new NoteTexts(this.app);
  readonly privacy = new PrivateNotes(this.app, this.texts);
  readonly scopes = new Scopes(this.app, path => this.index.excludes(path));
  readonly checks = new Checks({
    closed: (offer, askers) => this.privacy.offer(offer, askers),
    kept: ({ path, text }, texts) => this.privacy.passage(path, text, texts),
    asked: () => Promise.all([...this.views].map(view => view.asked())),
    inScope: ({ scope }, path, texts) => !scope || this.scopes.holds(scope, path, texts),
    context: paths => contextNow(this.app, paths, this.texts),
    note: async path => {
      const file = this.index.excludes(path) ? null : this.app.vault.getAbstractFileByPath(path);
      return file instanceof TFile ? this.texts.read(file, true) : undefined;
    },
    save: async (key, score) => { await this.scoreCache?.set(key, score); },
  }, question => { for (const view of this.views) view.answered(question); this.listsOutdated(); });
  stopped = false;
  readonly views = new Set<QueryView>();
  readonly pairs = new Set<PairView>();
  readonly untouched = new Set<UntouchedView>();
  /** The question that a note asks by its name, once in each page of it. */
  readonly autoViews = new OneInNote();
  private refreshTimer?: number;
  private scopeTimer?: number;
  private fileTimers = new Map<string, number>();
  /** Settings are read and written one change at a time. */
  private settingsTurn: Promise<void> = Promise.resolve();
  private scoreCache?: ScoreCache;
  private retrieval!: LocalRetrieval;
  private corpusSource?: Block[];
  private corpus: Block[] = [];
  /** The text each query note had when its choices were last written. */
  private readonly choiceWrites = new Map<string, string>();
  private readonly pause = new TypingPause(path => openEditors(this.app, path).length > 0);
  private readonly writesUnderWay = new Set<Promise<unknown>>();
  private readonly lastingChoices = new LastingChoices(this.app, (file, update) => this.putChoices(file, update), path => openEditors(this.app, path), (file, disk) => panesSay(this.app, file, disk));

  async onload(): Promise<void> {
    await this.loadSettings();
    this.retrieval = new LocalRetrieval(() => new EmbeddingIndex({
      read: name => this.app.vault.adapter.readBinary(`${this.pluginDirectory()}/embeddings/${name}`),
      readWorker: async () => EMBEDDING_WORKER_SOURCE,
    }), () => downloadEmbeddings(this.app.vault.adapter, this.pluginDirectory()));
    this.addCommand({ id: "build-query", name: "Ask your vault", callback: () => this.askVault() });
    this.addCommand({ id: "two-questions", name: "Put two questions side by side", callback: () => { void this.openPair(); } });
    this.addCommand({ id: "untouched", name: SEE_UNTOUCHED, callback: () => { void this.openUntouched(this.placeOf(this.app.workspace.getActiveFile())); } });
    this.addCommand({ id: "try-question", name: "Try a question", callback: () => { void this.openTry(); } });
    this.addCommand({ id: "against-sentence", name: AGAINST_SENTENCE, callback: () => this.againstSelection() });
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, { file }) => {
      const words = selectionOf(editor);
      if (file && words.trim()) menu.addItem(item => item.setTitle("Find what argues against this").setIcon("scale").onClick(() => this.againstSentence(words, [file.path])));
    }));
    this.register(onePress(this.addRibbonIcon("search", "Ask your vault", () => this.askVault())));
    const directory = this.pluginDirectory();
    const cachePath = `${directory}/scores-v1.json`;
    const adapter = this.app.vault.adapter;
    if (adapter) {
      let reported = false;
      const onError = (error: unknown) => {
        console.warn("Qualitative Query: score cache unavailable", error);
        if (!reported) { reported = true; new Notice("Qualitative Query could not persist some scores. Check available disk space and restart Obsidian."); }
      };
      try {
        const identityPath = `${directory}/score-cache-id.json`;
        let identity: string;
        if (await adapter.exists(identityPath)) {
          const storedIdentity = parseObject(await adapter.read(identityPath)).id;
          if (typeof storedIdentity !== "string" || !/^[a-f0-9-]{36}$/.test(storedIdentity)) throw new Error("Invalid score cache identity file.");
          identity = storedIdentity;
        } else {
          identity = crypto.randomUUID();
          await adapter.write(identityPath, JSON.stringify({ id: identity }));
        }
        this.scoreCache = new ScoreCache({ read: async () => await adapter.exists(cachePath) ? adapter.read(cachePath) : null },
          { databaseName: `qualitative-query-scores-v2-${identity}`, onError });
        await this.forgetPermissions(identity);
      } catch (error) { onError(error); }
    }
    this.marks = this.openMarks();
    this.index = new VaultIndex(this.app.vault, () => this.exclusions());
    this.rebuildClient();
    for (const language of ["qualitative-query", "qq"]) {
      this.registerMarkdownCodeBlockProcessor(language, (source, el, ctx) => {
        if (el.closest(".qq-source-content")) { el.createEl("pre", { text: source }); return; }
        this.mount(el, ctx, source);
      });
    }
    this.registerMarkdownPostProcessor((el, ctx) => {
      if (el.closest(".qq-view") || !this.inQueryFolder(ctx.sourcePath)) return;
      const key = `${ctx.docId}:${ctx.sourcePath}`;
      if (el.querySelector(".qq-view, .block-language-qualitative-query, .block-language-qq")) return;
      this.autoViews.offer(key, el, () => this.mount(el.createDiv({ cls: "qq-auto-view" }), ctx, undefined, key));
    });
    // Obsidian fills a tab of an earlier session as soon as it knows this kind, so all that it needs is there by now.
    this.registerView(TRY_VIEW, leaf => new TryView(leaf, this));
    this.registerView(PAIR_VIEW, leaf => new PairView(leaf, this));
    this.registerView(UNTOUCHED_VIEW, leaf => new UntouchedView(leaf, this));
    this.privacy.origins.changed = () => { void this.app.workspace.requestSaveLayout(); };
    for (const event of this.privacy.origins.watch(this.app.vault)) this.registerEvent(event);
    // Until the layout is ready, Obsidian has not listed the vault: a scan finds no notes, and every
    // note then arrives as a new one. Open questions wait for the first scan.
    this.app.workspace.onLayoutReady(() => {
      this.start();
      // Notes that nobody had listed yet were not there for the first look.
      this.privacy.origins.lookAtAll();
      // Obsidian loads a tab in the background only when a person looks at it. Without this, a close before that would say nothing about its words.
      for (const leaf of this.app.workspace.getLeavesOfType(TRY_VIEW)) void leaf.loadIfDeferred();
    });
    this.addSettingTab(new SettingsTab(this.app, this));
    this.addCommand({ id: "reindex-vault", name: "Reindex vault", callback: () => void this.scan() });
    this.addCommand({ id: "refresh-selection", name: SEE_CHANGES, checkCallback: checking => {
      const file = this.app.workspace.getActiveFile(), saved = file && this.isSavedNote(file) ? file : undefined;
      if (saved && !checking) this.openRefresh(saved);
      return saved !== undefined;
    } });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile && this.isSavedNote(file)) menu.addItem(item => item.setTitle(SEE_CHANGES).setIcon("git-compare").onClick(() => this.openRefresh(file)));
      const place = this.placeOf(file);
      if (place) menu.addItem(item => item.setTitle(SEE_UNTOUCHED).setIcon("scan-search").onClick(() => { void this.openUntouched(place); }));
    }));
    this.registerEvent(this.app.workspace.on("quit", tasks => {
      this.pause.end();
      for (const write of this.writesUnderWay) tasks.addPromise(write.catch(() => undefined));
    }));
    // The links of a new saved note are known a moment after it was made.
    this.registerEvent(this.app.metadataCache.on("resolve", file => { if (file.path.startsWith(`${BAKED_FOLDER}/`)) for (const view of this.views) view.readChanged(); }));
    this.addCommand({ id: "refresh-queries", name: "Refresh open questions", callback: () => this.scheduleQueries() });
  }

  /** Also a saved selection that a person moved to another folder, when it is on the screen. */
  private isSavedNote(file: TFile): boolean {
    if (file.extension !== "md") return false;
    return file.path.startsWith(`${BAKED_FOLDER}/`) || this.app.workspace.getLeavesOfType("markdown").some(({ view }) => view instanceof MarkdownView && view.file === file && isSaved(view.getViewData()));
  }
  savedFrom(path: string): TFile[] {
    const { resolvedLinks } = this.app.metadataCache, folder = this.app.vault.getAbstractFileByPath(BAKED_FOLDER), saved: TFile[] = [];
    const walk = (at: TAbstractFile | null) => { if (at instanceof TFolder) at.children.forEach(walk); else if (at instanceof TFile && resolvedLinks[at.path]?.[path]) saved.push(at); };
    walk(folder);
    return saved.sort((a, b) => b.stat.ctime - a.stat.ctime);
  }
  openRefresh(saved: TFile): void { new RefreshDialog(this.app, this, saved, file => { void openInFront(this.app, file); }).open(); }

  private askVault(): void { new QueryBuilder(this.app, this.settings.queryFolder, this.scopes, this).open(); }

  /** Words that were closed without a save, the newest last. In memory only: to try a question leaves nothing. */
  private readonly closedTries: ClosedTries[] = [];
  lastClosed(): ClosedTries | undefined { return this.closedTries[this.closedTries.length - 1]; }
  forgetClosed(closed: ClosedTries): void { const at = this.closedTries.indexOf(closed); if (at >= 0) this.closedTries.splice(at, 1); }
  closedTry(closed: ClosedTries): void {
    this.closedTries.push(closed);
    if (this.closedTries.length > MAX_CLOSED) this.closedTries.shift();
    closedNotice(closed, () => { this.forgetClosed(closed); void this.openTry(closed.state); });
  }

  /** Without a state, the tab that is open, with its words. */
  async openTry(state?: TriesState): Promise<void> {
    const { workspace } = this.app, open = state ? undefined : workspace.getLeavesOfType(TRY_VIEW)[0], leaf = open ?? workspace.getLeaf("tab");
    if (!open) await leaf.setViewState({ type: TRY_VIEW, active: true, state: state && { ...state } });
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof TryView) leaf.view.focusWords();
  }

  /** The selected words of the note in front, as the sentence. Without a selection, an empty place for one. */
  private againstSelection(): void {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView), path = view?.file?.path;
    // An editor holds the text of its note and nothing else: an embed is a link there. A page can show words of any note.
    if (!view || view.getMode() === "source") { this.againstSentence(view ? selectionOf(view.editor) : "", path === undefined ? undefined : [path]); return; }
    const { words, pieces } = selectedIn(view.containerEl);
    void this.privacy.look().then(() => path === undefined ? undefined : notesOf(pieces, path, this.app, this.texts, path => this.privacy.why(path) !== undefined)).catch(() => undefined).then(from => this.againstSentence(words, from));
  }
  /** `from`: the notes of the words. While one of them is private, the words are too. Undefined when that is not known. */
  private againstSentence(selected: string, from: readonly string[] | undefined): void {
    const question = sentenceFrom(selected);
    if (question.length > LONGEST) { new Notice(`You selected ${question.length.toLocaleString()} letters. Select one sentence, or a few: ${LONGEST} letters at most.`); return; }
    void this.openTry(stateOf(newWording({ lookFor: AGAINST, question }), "", question ? this.privacy.origins.beginAll(from) : undefined));
  }

  openTries(): OpenTry[] { return this.app.workspace.getLeavesOfType(TRY_VIEW).flatMap(({ view }) => view instanceof TryView ? view.openTries() : []); }
  showTry(key: string): void {
    const leaf = this.app.workspace.getLeavesOfType(TRY_VIEW).find(({ view }) => view instanceof TryView && view.showTry(key));
    if (leaf) void this.app.workspace.revealLeaf(leaf);
  }
  triesChanged(): void { for (const pair of this.pairs) pair.outdated(); }
  /** The tabs that show answers of saved questions beside something else. */
  private listsOutdated(): void { for (const list of [...this.pairs, ...this.untouched]) list.outdated(); }

  /** Without a place, the person chooses one in the tab. */
  private async openUntouched(place?: Place): Promise<void> {
    const { workspace } = this.app, leaf = workspace.getLeavesOfType(UNTOUCHED_VIEW)[0] ?? workspace.getLeaf("tab");
    if (!(leaf.view instanceof UntouchedView)) await leaf.setViewState({ type: UNTOUCHED_VIEW, active: true });
    await workspace.revealLeaf(leaf);
    if (!(leaf.view instanceof UntouchedView)) return;
    if (place) await leaf.view.lookAt(place); else leaf.view.pick();
  }
  private placeOf(file: TAbstractFile | null): Place | undefined {
    if (file instanceof TFolder) return file.path === "/" ? { folder: "" } : this.index.excludes(file.path) ? undefined : { folder: file.path };
    return file instanceof TFile && file.extension === "md" && !this.index.excludes(file.path) ? { note: file.path } : undefined;
  }
  /** The words of a passage, as the words to search with. They are private as long as their note is. */
  askAbout(words: string, path: string): void {
    const all = sentenceFrom(words), question = all.length > LONGEST ? all.slice(0, LONGEST).replace(/\s+\S*$/, "") : all;
    void this.openTry(stateOf(newWording({ question }), "", this.privacy.origins.beginAll([path])));
  }

  /** Without a question: the one on the screen, if there is one, in the tab that is open or in a new one. */
  async openPair(first?: Question): Promise<void> {
    const { workspace } = this.app, asked = first ?? await this.questionInFront(), open = first ? undefined : workspace.getLeavesOfType(PAIR_VIEW)[0], leaf = open ?? workspace.getLeaf("tab");
    if (!open) await leaf.setViewState({ type: PAIR_VIEW, active: true });
    await workspace.revealLeaf(leaf);
    if (open || !asked || !(leaf.view instanceof PairView)) return;
    await leaf.view.take(0, asked);
    await leaf.view.pick(1);
  }
  private async questionInFront(): Promise<Question | undefined> {
    const tried = this.app.workspace.getActiveViewOfType(TryView)?.inFields();
    if (tried) return { words: tried.words, asked: tried.asked, tried };
    const file = this.app.workspace.getActiveFile();
    return file?.extension === "md" ? (await new Questions(this).of(file).catch(() => []))[0] : undefined;
  }
  /** The question that stands in this block of a note. */
  async besideOther(path: string, block: string | undefined): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path), all = file instanceof TFile ? await new Questions(this).of(file) : [], wanted = block?.trim();
    const question = all.find(({ asked }) => asked.block?.trim() === wanted) ?? all[0];
    if (question) await this.openPair(question); else new Notice(`${path} asks nothing that can be read now.`);
  }

  tryWords(spec: QuerySpec, text: string, from: string, against = false): void {
    const wording = wordingOf(spec), taken = specOf(wording);
    // A line without a value lets no note in. Without the line, the question would look everywhere.
    if (JSON.stringify(taken.scope) !== JSON.stringify(spec.scope)) { new Notice("One of the lines “folder”, “tag” or “period” of this question cannot be taken over. Correct it in the note first."); return; }
    const same = askedKey(taken) === askedKey(spec);
    if (!same) new Notice("A line break or a row of backticks in the words or the rules was replaced, so this counts as another question. Its scores, and your choices about its passages, stay with the saved one.");
    if (isBlank(wording)) { void this.openTry(); return; }
    void this.openTry((against ? againstStateOf : stateOf)(wording, same ? choicesFor(text, spec) : "", this.privacy.origins.begin(from)));
  }

  /** Test builds of 0.5.0 stored what each question could send. Nothing reads that now, and nothing may. No published version made it. */
  private async forgetPermissions(identity: string): Promise<void> {
    const { adapter } = this.app.vault, path = `${this.pluginDirectory()}/send-limits-id.json`, ids: unknown[] = [identity];
    if (await adapter.exists(path)) {
      const named: Record<string, unknown> = await adapter.read(path).then(parseObject).catch(() => ({}));
      ids.push(named.id, named.before);
      await adapter.remove(path);
    }
    for (const id of ids) if (typeof id === "string") try { window.indexedDB.deleteDatabase(`qualitative-query-limits-v1-${id}`); } catch { /* No storage, so nothing was stored. */ }
  }

  /**
   * On this device and in this vault only. Obsidian keeps the name of the database apart for each vault, so a copy of
   * a vault does not share what was read in the first one.
   */
  private openMarks(): ReadMarks {
    const kept: unknown = this.app.loadLocalStorage(MARKS), id = typeof kept === "string" && /^[a-f0-9-]{36}$/.test(kept) ? kept : crypto.randomUUID();
    // A full storage must not stop the plugin. The marks then last until Obsidian closes.
    if (id !== kept) try { this.app.saveLocalStorage(MARKS, id); } catch (error) { console.warn("Qualitative Query: marks will not outlast this session", error); }
    return new ReadMarks(new DeviceReadStore(`qualitative-query-read-v1-${id}`), new Fingerprints(parseInt(id.slice(0, 8), 16)));
  }
  async forgetMarks(): Promise<void> {
    await this.marks.forgetAll();
    for (const view of this.views) view.readChanged();
  }

  private start(): void {
    if (this.stopped) return;
    // Listen first, so a change during the scan is not missed.
    this.registerEvent(this.app.vault.on("create", file => this.scheduleIndex(file)));
    this.registerEvent(this.app.vault.on("modify", file => { this.privacy.changed(file.path); if (file instanceof TFile) void this.texts.saved(file); this.modified(file); }));
    this.registerEvent(this.app.workspace.on("editor-change", (editor, { file }) => { if (file) { const text = editor.getValue(); this.texts.typed(file.path, text); this.privacy.typed(file.path, text); this.lastingChoices.shows(file.path, editor, text); this.pause.typed(file.path); } this.checks.revision++; }));
    this.texts.takeOpen();
    // Obsidian reads a note some time after it is written, and what it reads is a second witness of the mark.
    this.registerEvent(this.app.metadataCache.on("changed", file => { this.privacy.origins.touched(file.path); if (this.privacy.reread(file.path)) { this.invalidateViews(); this.scheduleQueries(); } else if (this.scopes.reread(file)) this.scopeChanged(); }));
    this.registerEvent(this.app.vault.on("delete", file => {
      this.invalidateViews();
      this.index.remove(file.path);
      this.scheduleQueries();
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      window.clearTimeout(this.fileTimers.get(oldPath));
      this.fileTimers.delete(oldPath);
      this.index.remove(oldPath, file.path);
      for (const closed of this.closedTries) closed.state = renamedIn(closed.state, oldPath, file.path);
      if (file instanceof TFolder) this.scopes.renamed(oldPath, file.path);
      if (file instanceof TFile && file.extension !== "md") { this.invalidateViews(); this.scheduleQueries(); }
      else this.scheduleIndex(file);
    }));
    void this.index.initialScan().then(() => this.look());
  }

  /** Also without an open question: a private note that is renamed or deleted later leaves its name in links. */
  private look(): void { if (this.client && !this.stopped) void this.privacy.look(); }

  async readAgain(): Promise<void> {
    await this.index.retryUnreadable();
    this.invalidateViews(); this.scheduleQueries();
  }

  /** The mark goes in the note itself, so it syncs, shows, and can be deleted like any other word. */
  async keepPrivate(path: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return `${path} is not there now. Nothing was marked.`;
    try {
      // It counts as private from this moment, also while the write waits.
      const marked = this.privacy.mark(file, async update => { await this.pause.restBriefly(file.path); await insertInNote(this.app, file, update); });
      this.beforeQuit(marked);
      this.checks.revision++;
      return `${path} is private now: ${await marked}. The note does not go to Jev from now on. To undo this, delete that word.`;
    } catch (error) { return `Could not mark ${path}, so it is not private. ${error instanceof Error ? error.message : String(error)}`; }
    finally { this.checks.revision++; this.scheduleQueries(); }
  }

  private mount(el: HTMLElement, ctx: MarkdownPostProcessorContext, source?: string, autoKey?: string): QueryView {
    const view = new QueryView(this, el, ctx.sourcePath, source, autoKey);
    ctx.addChild(view);
    return view;
  }

  async loadSettings(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.settings.apiKey = this.app.secretStorage.getSecret("qualitative-query-api-key") ?? "";
  }

  /**
   * Change these settings and no others. Another device can have changed the rest since this one read them, and
   * until 0.5.0 the next change here wrote the old values over them.
   */
  changeSettings(change: Partial<Settings>): Promise<void> {
    const { apiKey, ...changed } = change;
    if (apiKey !== undefined) this.app.secretStorage.setSecret("qualitative-query-api-key", apiKey);
    // In force at once: a folder that is now skipped must not wait for the disk.
    this.adoptSettings({ ...this.settings, ...change });
    return this.inSettingsTurn(async () => {
      if (!Object.keys(changed).length) return;
      this.adoptSettings({ ...normalizeSettings({ ...await this.storedSettings(), ...changed }), apiKey: this.settings.apiKey });
      const { apiKey: _secret, ...data } = this.settings;
      await this.saveData(data);
    });
  }

  /** Obsidian calls this when the settings file was changed by something else, such as a sync. */
  onExternalSettingsChange(): Promise<void> {
    return this.inSettingsTurn(async () => { this.adoptSettings({ ...normalizeSettings(await this.storedSettings()), apiKey: this.settings.apiKey }); });
  }

  private inSettingsTurn(work: () => Promise<void>): Promise<void> {
    const turn = this.settingsTurn.then(work);
    this.settingsTurn = turn.catch(() => undefined);
    return turn;
  }

  /** A file that a sync has only half written cannot be read. What is known here stays then. */
  private async storedSettings(): Promise<Record<string, unknown>> {
    const stored: unknown = await this.loadData().catch(() => undefined);
    return record(stored) ? stored : { ...this.settings };
  }

  private adoptSettings(next: Settings): void {
    const before = this.settings;
    this.settings = next; this.checks.revision++;
    if (this.stopped || JSON.stringify(next) === JSON.stringify(before)) return;
    if (next.apiKey !== before.apiKey || next.model !== before.model || next.passagesPerRequest !== before.passagesPerRequest) this.rebuildClient();
    if (next.excludedFolders !== before.excludedFolders || next.queryFolder !== before.queryFolder) void this.scan();
    else this.scheduleQueries();
  }

  private rebuildClient(): void {
    const { apiKey, model, passagesPerRequest } = this.settings;
    this.invalidateViews();
    this.client = apiKey.trim() ? new JevClient(apiKey, model, passagesPerRequest) : null;
    this.checks.use(this.client);
    this.engine = new QueryEngine(this.client, () => this.searchableBlocks(), (question, blocks, limit, signal, notes) => this.retrieval.search(question, blocks, limit, signal, notes), path => readContextBlocks(this.app, path), scoreNamespace(model, this.client?.batchSize), this.scoreCache, this.checks, this.privacy, this.scopes);
    this.scheduleQueries();
  }

  private searchableBlocks(): Block[] {
    const source = this.index.blocks;
    if (source !== this.corpusSource) {
      this.corpusSource = source;
      this.corpus = source.filter(isPassage);
    }
    return this.corpus;
  }

  private pluginDirectory(): string { return this.manifest?.dir ?? `${this.app.vault.configDir}/plugins/qualitative-query`; }

  embeddingStatus(): string { return this.retrieval.status; }

  restartLocalSearch(): void {
    this.retrieval.restart(); this.invalidateViews(); this.scheduleQueries();
  }

  async restoreEmbeddings(): Promise<void> {
    await this.retrieval.restore();
    if (this.stopped) return;
    this.invalidateViews(); this.scheduleQueries();
  }

  /**
   * A choice changes no question and no source, so writing one must not run every open question
   * again. Only a note outside
   * the searched folders qualifies; elsewhere the write is a source edit like any other.
   */
  async writeChoices(file: TFile, update: (text: string) => string, from?: QueryView): Promise<void> {
    const write = this.pause.rest(file.path).then(() => this.putChoices(file, text => { const next = update(text); this.lastingChoices.made(file.path, text, next, update); return next; }));
    this.beforeQuit(write);
    await write;
    for (const view of this.views) if (view !== from && view.path === file.path) void view.choicesChanged();
    this.listsOutdated();
  }

  /** Obsidian does not close before this is written. Each write that waits for a pause must come here. */
  private beforeQuit(write: Promise<unknown>): void {
    this.writesUnderWay.add(write);
    const over = () => { this.writesUnderWay.delete(write); };
    write.then(over, over);
  }

  private async putChoices(file: TFile, update: (text: string) => string): Promise<void> {
    const known = await this.app.vault.cachedRead(file);
    await this.app.vault.process(file, text => {
      const next = update(text);
      // Text that Obsidian has not told us about yet may hold a new question; let its event through.
      if (text === known && this.index.excludes(file.path)) this.choiceWrites.set(file.path, next);
      return next;
    });
  }
  private async keepChoices(file: TFile): Promise<void> {
    if (!await this.lastingChoices.look(file)) return;
    for (const view of this.views) if (view.path === file.path) void view.choicesChanged();
    this.listsOutdated();
  }

  private modified(file: TAbstractFile): void {
    if (file instanceof TFile) void this.keepChoices(file).catch(() => undefined);
    const written = this.choiceWrites.get(file.path);
    if (written === undefined || !(file instanceof TFile)) { this.scheduleIndex(file); return; }
    const other = () => { this.choiceWrites.delete(file.path); this.scheduleIndex(file); };
    void this.app.vault.cachedRead(file).then(text => { if (text !== written) other(); }, other);
  }

  private exclusions(): string[] {
    return [...this.settings.excludedFolders.split(",").map(value => value.trim()).filter(Boolean), this.app.vault.configDir, this.settings.queryFolder, BAKED_FOLDER];
  }

  private inQueryFolder(path: string): boolean {
    const folder = this.settings.queryFolder.replace(/^\/+|\/+$/g, "");
    return Boolean(folder && path.startsWith(`${folder}/`));
  }

  private invalidateViews(): void {
    this.checks.revision++;
    for (const view of this.views) view.invalidate();
    this.listsOutdated();
  }

  private async scan(): Promise<void> {
    if (this.stopped) return;
    this.invalidateViews();
    await this.index.initialScan();
    if (!this.stopped) this.scheduleQueries();
  }

  private scheduleIndex(file: TAbstractFile): void {
    if (this.stopped) return;
    if (file instanceof TFile && file.extension !== "md") return;
    this.invalidateViews();
    // Each note in a folder has an event of its own. To read the whole vault again would hold the old folder on the screen for seconds.
    if (!(file instanceof TFile)) { this.scheduleQueries(); return; }
    const path = file.path;
    window.clearTimeout(this.fileTimers.get(path));
    const timer = window.setTimeout(() => {
      this.fileTimers.delete(path);
      void this.index.indexFile(file).finally(() => this.scheduleQueries());
    }, 250);
    this.fileTimers.set(path, timer);
  }

  /** A tag or a date moved a note in or out of a question. Obsidian can read thousands of notes in a row, so this does not start again with each. */
  private scopeChanged(): void {
    this.checks.revision++;
    this.scopeTimer ??= window.setTimeout(() => { this.scopeTimer = undefined; this.scheduleQueries(); }, 700);
  }

  private scheduleQueries(): void {
    if (this.stopped) return;
    window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.look();
      for (const view of this.views) void view.refresh();
      this.listsOutdated();
    }, 300);
  }

  onunload(): void {
    this.stopped = true;
    window.clearTimeout(this.refreshTimer); window.clearTimeout(this.scopeTimer);
    for (const timer of this.fileTimers.values()) window.clearTimeout(timer);
    this.fileTimers.clear(); this.choiceWrites.clear(); this.lastingChoices.forget(); this.pause.end();
    this.checks.use(null);
    this.retrieval?.dispose();
    this.index?.dispose();
    this.corpusSource = undefined; this.corpus = [];
    void this.scoreCache?.close(); void this.marks?.close();
    this.autoViews.forget();
    for (const view of [...this.views]) view.unload();
  }
}
