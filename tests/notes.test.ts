import { describe, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import { createUniqueNote, freePath } from "../src/notes";

function vaultFixture() {
  const entries = new Map<string, unknown>();
  const create = vi.fn(async (path: string, text: string) => {
    await Promise.resolve();
    if (entries.has(path)) throw new Error("exists");
    const file = Object.assign(new TFile(), { path });
    entries.set(path, { file, text }); return file;
  });
  const app = { vault: {
    getAbstractFileByPath: (path: string) => entries.get(path), create,
    createFolder: vi.fn(async (path: string) => {
      await Promise.resolve();
      if (entries.has(path)) throw new Error("exists");
      entries.set(path, {});
    }),
  } } as unknown as App;
  return { app, entries, create };
}
it("serializes same-title saves including creation of a shared folder", async () => {
  const { app, entries } = vaultFixture();
  const files = await Promise.all([createUniqueNote(app, "Questions", "Example", "first"), createUniqueNote(app, "Questions", "Example", "second")]);
  expect(files.map(file => file.path)).toEqual(["Questions/Example.md", "Questions/Example 2.md"]);
  expect(entries.get(files[0].path)).toMatchObject({ text: "first" });
  expect(entries.get(files[1].path)).toMatchObject({ text: "second" });
});
it("retries a collision caused by an external writer", async () => {
  const { app, create, entries } = vaultFixture();
  create.mockImplementationOnce(async path => { entries.set(path, { text: "external" }); throw new Error("exists"); });
  expect((await createUniqueNote(app, "", "Example", "ours")).path).toBe("Example 2.md");
  expect(entries.get("Example.md")).toEqual({ text: "external" });
});
it("preserves storage errors and allows later saves after failure", async () => {
  const { app, create } = vaultFixture();
  create.mockRejectedValueOnce(new Error("disk full"));
  await expect(createUniqueNote(app, "", "Example", "first")).rejects.toThrow("disk full");
  expect(create).toHaveBeenCalledTimes(1);
  expect((await createUniqueNote(app, "", "Example", "second")).path).toBe("Example.md");
});

describe("a name that a disk takes", () => {
  const bytes = (text: string) => new TextEncoder().encode(text).length, name = (title: string, taken: string[] = []) => freePath({ vault: { getAbstractFileByPath: (path: string) => taken.includes(path) ? {} : null } } as unknown as App, "", title);
  /** What 0.9.0 made of a title. */
  const old = (title: string) => (Array.from(title, char => char.charCodeAt(0) < 32 ? " " : char).join("").replace(/[\\/:*?"<>|#[\]^]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Query") + ".md";
  const HINDI = "एकांत और अकेलापन के बीच क्या अंतर है और यह हमारे जीवन को किस प्रकार प्रभावित करता है जब हम घर से दूर हैं", CHINESE = "孤独和寂寞有什么区别".repeat(12);
  it.each([["Hindi", HINDI], ["Chinese", CHINESE], ["emoji", "😀".repeat(80)]])("is at most 255 bytes, with its number: %s", (_what, title) => {
    const taken: string[] = [];
    for (let i = 0; i < 12; i++) { const path = name(title, taken); expect(bytes(path)).toBeLessThanOrEqual(255); expect(bytes(path)).toBeGreaterThan(200); expect(() => encodeURIComponent(path)).not.toThrow(); expect(taken).not.toContain(path); taken.push(path); }
  });
  it("does not end in half a sign, and holds none", () => { expect(name(`${"s".repeat(99)}😀 x`)).toBe(`${"s".repeat(99)}.md`); expect(name("a \ud83d b")).toBe("a \ufffd b.md"); });
  it.each([["...", "Query.md"], [". . so what", "so what.md"], [".hidden", "hidden.md"], ["/.x", "x.md"]])("does not begin with a dot: %j", (title, path) => { expect(name(title)).toBe(path); });
  it("stays what it was when it worked before", () => {
    for (const title of ["What is solitude?", "solitude silence.", "a...b", "CON", "///", "x".repeat(400), "é".repeat(100), "孤独".repeat(42), `${"word ".repeat(40)}`, "😀 why"]) expect(name(title)).toBe(old(title));
  });
});
