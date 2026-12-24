// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import QualitativeQueryPlugin from "../src/main";
import { DEFAULT_SETTINGS, SettingsTab, type Settings } from "../src/settings";
import { installObsidianDom } from "./dom";

installObsidianDom();
function tab() {
  const changes: Array<Partial<Settings>> = [];
  const plugin = { settings: { ...DEFAULT_SETTINGS, apiKey: "lab-key", excludedFolders: "Private" }, embeddingStatus: () => "", marks: { size: async () => ({ questions: 0, bytes: 0 }) }, changeSettings: async (change: Partial<Settings>) => { changes.push(change); } };
  const page = new SettingsTab({} as never, plugin as never); page.display();
  const field = (name: string) => page.containerEl.querySelector<HTMLInputElement>(`[data-name="${name}"] input`)!;
  const type = (name: string, value: string) => { for (let i = 0; i <= value.length; i++) { field(name).value = value.slice(0, i); field(name).dispatchEvent(new Event("input")); } };
  return { changes, plugin, page, field, type };
}
const fields = [["Jev API key", "apiKey", "other-key", "other-key"], ["Jev model", "model", "jev-1.14.0", "jev-1.14.0"], ["Passages per request", "passagesPerRequest", "25", 25], ["Passages to check", "candidateLimit", "500", 500], ["Skip folders", "excludedFolders", "Private, Diary", "Private, Diary"], ["Questions folder", "queryFolder", "Asked", "Asked"]] as const;
it.each(fields)("applies “%s” when the reader has finished it, not letter by letter", async (name, key, typed, value) => {
  const t = tab(); t.type(name, typed); expect(t.changes).toEqual([]);
  t.field(name).dispatchEvent(new Event("change")); expect(t.changes).toEqual([{ [key]: value }]);
});
it("applies what was typed when the settings are closed, once", async () => {
  const t = tab(); t.type("Jev model", "jev-1.14.0"); t.page.hide(); await new Promise(resolve => setTimeout(resolve));
  expect(t.changes).toEqual([{ model: "jev-1.14.0" }]);
  t.field("Jev model").dispatchEvent(new Event("change")); t.page.hide(); await new Promise(resolve => setTimeout(resolve)); expect(t.changes).toHaveLength(1);
});

describe("settings that another device changes", () => {
  /** The plugin over one settings file, which others write too. */
  async function shared(stored: unknown = { excludedFolders: "Private", threshold: .3 }) {
    const file = { data: stored as Record<string, unknown> | undefined, broken: false }, secrets: string[] = ["lab-key"];
    const plugin = new (QualitativeQueryPlugin as unknown as new (app: unknown) => QualitativeQueryPlugin)({ vault: { configDir: ".obsidian" }, secretStorage: { getSecret: () => secrets.at(-1), setSecret: (_id: string, key: string) => { secrets.push(key); } } });
    Object.assign(plugin, { loadData: async () => { if (file.broken) throw new SyntaxError("half written"); return structuredClone(file.data); }, saveData: async (data: Record<string, unknown>) => { file.data = structuredClone(data); } });
    const scans = vi.fn(async () => {}); (plugin as unknown as { index: unknown }).index = { initialScan: scans, blocks: [], excludes: () => false };
    await plugin.loadSettings(); return { plugin, file, scans, secrets };
  }
  it("takes over what a sync wrote, and searches the folders again", async () => {
    const { plugin, file, scans } = await shared();
    file.data = { excludedFolders: "Private, Diary", threshold: .3 }; await plugin.onExternalSettingsChange();
    expect(plugin.settings).toMatchObject({ excludedFolders: "Private, Diary", threshold: .3, apiKey: "lab-key" }); expect(scans).toHaveBeenCalledTimes(1);
  });
  it("does not write old values over them, also before Obsidian told us", async () => {
    const { plugin, file } = await shared(); file.data = { excludedFolders: "Private, Diary", threshold: .3 };
    await Promise.all([plugin.changeSettings({ threshold: .6 }), plugin.changeSettings({ resultLimit: 12 })]);
    expect(file.data).toMatchObject({ excludedFolders: "Private, Diary", threshold: .6, resultLimit: 12 }); expect(plugin.settings.excludedFolders).toBe("Private, Diary"); expect(file.data).not.toHaveProperty("apiKey");
  });
  it("skips a folder at once, not when the file is written", async () => {
    const { plugin } = await shared(), saving = plugin.changeSettings({ excludedFolders: "Diary" }); expect(plugin.settings.excludedFolders).toBe("Diary"); await saving;
  });
  it("keeps what it knows when the file is half written", async () => {
    const { plugin, file } = await shared(); file.broken = true; await plugin.onExternalSettingsChange(); expect(plugin.settings.excludedFolders).toBe("Private");
    await plugin.changeSettings({ threshold: .6 }); expect(file.data).toMatchObject({ excludedFolders: "Private", threshold: .6 });
  });
  it("ends a check when the model, the key or the request size changes, and not for other settings", async () => {
    const { plugin } = await shared(), use = vi.spyOn(plugin.checks, "use");
    await plugin.changeSettings({ threshold: .6 }); expect(use).not.toHaveBeenCalled();
    for (const change of [{ model: "jev-1.14.0" }, { apiKey: "other" }, { passagesPerRequest: 3 }]) await plugin.changeSettings(change);
    expect(use).toHaveBeenCalledTimes(3); await plugin.changeSettings({ apiKey: "" }); expect(plugin.client).toBeNull();
  });
});
