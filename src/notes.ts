import { TFile, type App } from "obsidian";

/** The longest name of a file that the usual file systems take, in bytes. A Hindi or Chinese sign has three. */
const MAX_BYTES = 255;
const bytes = (text: string): number => new TextEncoder().encode(text).length;

export function safeTitle(title: string): string {
  const line = Array.from(title, char => char.charCodeAt(0) < 32 ? " " : char).join("").replace(/[\\/:*?"<>|#[\]^]/g, " ").replace(/\s+/g, " ").trim();
  // Half a sign becomes this one on the disk. A name that begins with a dot is a hidden file, which Obsidian does not list.
  return line.replace(/[\ud800-\udfff]/gu, "\ufffd").replace(/^\.[.\s]*/, "").slice(0, 100).replace(/[\ud800-\udbff]$/, "") || "Query";
}

/** The name of the note with this number. Only a name that no disk takes gets shorter. */
function fileName(title: string, number: number): string {
  const end = `${number === 1 ? "" : ` ${number}`}.md`, name = safeTitle(title), room = MAX_BYTES - bytes(end);
  if (bytes(name) <= room) return name + end;
  const signs = Array.from(name);
  while (bytes(signs.join("")) > room) signs.pop();
  // A joiner waits for a sign that is not there any more.
  return signs.join("").replace(/[\s\u200d]+$/, "") + end;
}

/** The name that a new note with this title gets now. */
export function freePath(app: App, folder: string, title: string): string {
  for (let number = 1; ; number++) { const path = `${folder ? folder + "/" : ""}${fileName(title, number)}`; if (!app.vault.getAbstractFileByPath(path)) return path; }
}

// All callers share one creation queue per vault, including folder preparation.
const creations = new WeakMap<App["vault"], Promise<unknown>>();

/** Create a new note without overwriting existing notes, even during concurrent saves. */
export function createUniqueNote(app: App, folder: string, title: string, text: string): Promise<TFile> {
  const create = async (): Promise<TFile> => {
    let current = "";
    for (const part of folder.split("/").filter(Boolean)) {
      current = current ? `${current}/${part}` : part;
      if (!app.vault.getAbstractFileByPath(current)) {
        try { await app.vault.createFolder(current); }
        catch (error) {
          // Another writer may create the folder while this operation awaits storage.
          if (!app.vault.getAbstractFileByPath(current)) throw error;
        }
      }
      if (app.vault.getAbstractFileByPath(current) instanceof TFile) throw new Error(`A note already occupies folder path: ${current}`);
    }
    for (;;) {
      const path = freePath(app, folder, title);
      try { return await app.vault.create(path, text); }
      catch (error) {
        // Retry only a confirmed collision, never a storage or permission failure.
        if (!app.vault.getAbstractFileByPath(path)) throw error;
      }
    }
  };
  const pending = (creations.get(app.vault) ?? Promise.resolve()).then(create, create);
  creations.set(app.vault, pending);
  const clear = () => { if (creations.get(app.vault) === pending) creations.delete(app.vault); };
  void pending.then(clear, clear);
  return pending;
}
