import { TFile, TFolder, type App } from "obsidian";
import { describe, expect, it } from "vitest";
import { dayOf } from "../src/note-date";
import { Scopes, type Scope } from "../src/scope";
import { parseQuery } from "../src/query";

const make = <T>(of: unknown, path: string): T => new (of as new (path: string) => T)(path);
type Cache = { tags?: Array<{ tag: string }>; frontmatter?: Record<string, unknown> } | null;
/** Notes by path, with what Obsidian read in them. `null`: Obsidian has not read it yet. */
function vault(notes: Record<string, Cache>, folders: string[] = [], excluded: string[] = []) {
  const files = new Map(Object.keys(notes).map(path => [path, make<TFile>(TFile, path)]));
  const inside = Object.keys(notes).flatMap(path => path.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/")));
  const dirs = new Map([...inside, ...folders].map(path => [path, make<TFolder>(TFolder, path)]));
  const app = { vault: { getMarkdownFiles: () => [...files.values()], getAllLoadedFiles: () => [...files.values(), ...dirs.values()], getAbstractFileByPath: (path: string) => files.get(path) ?? dirs.get(path) ?? null }, metadataCache: { getFileCache: (file: TFile) => notes[file.path] } } as unknown as App;
  const scopes = new Scopes(app, path => excluded.some(folder => path.startsWith(`${folder}/`)));
  return { scopes, notes, files, dirs, look: (scope: Partial<Scope>) => scopes.look({ folders: [], tags: [], periods: [], ...scope }), found: (scope: Partial<Scope>) => [...scopes.look({ folders: [], tags: [], periods: [], ...scope }).notes] };
}
const block = (lines: string) => parseQuery("Queries/T.md", "", "Queries", lines);

describe("the lines of a block", () => {
  it("say where the question looks, each as it is typed", () => {
    expect(block("question: Q\nfolder: Projects/A, B and C\nfolder: \"Other\"\ntag: #x, y\nperiod: 2025").scope).toEqual({ folders: ["Projects/A, B and C", "Other"], tags: ["#x, y"], periods: ["2025"] });
    expect(block("question: Q\nfolders: A\ntags: b").scope).toEqual({ folders: ["A"], tags: ["b"], periods: [] });
    expect(block("question: Q\nfolder:").scope).toEqual({ folders: [""], tags: [], periods: [] });
  });
  it("leave an old block as it was", () => {
    expect(block("question: Q\nlimit: 4").scope).toBeUndefined(); expect(block("What is solitude?")).toMatchObject({ question: "What is solitude?" });
    const old = block("What did we do\nperiod: the Renaissance"); expect(old.question).toBe("What did we do\nperiod: the Renaissance"); expect(old.scope).toBeUndefined(); expect(old.stray).toBe("period: the Renaissance");
  });
  it("are not taken from the properties of the note, which can use these names for something else", () => {
    expect(parseQuery("Queries/T.md", "---\nfolder: A\ntags: b\n---\n", "Queries", "question: Q").scope).toBeUndefined();
  });
  it("in the properties of a question note are named, because they do nothing", () => {
    const read = (path: string, head: string, lines?: string) => parseQuery(path, `---\n${head}\n---\n`, "Queries", lines).aside;
    expect(read("Queries/T.md", "question: Q\nfolder: A\nperiod: 2025\ntag: b")).toEqual(["folder", "period", "tag"]); expect(read("Queries/T.md", "folder: A", "question: Q")).toEqual(["folder"]); expect(read("Notes/T.md", "question: Q\nFolder: A")).toEqual(["Folder"]);
    expect(read("Queries/T.md", "folder: A", "question: Q\nfolder: B")).toBeUndefined(); expect(read("Notes/T.md", "folder: A", "question: Q")).toBeUndefined(); expect(read("Queries/T.md", "tags: x\nfolder:", "question: Q")).toBeUndefined();
  });
  it("are known in capitals too", () => { expect(block("What is solitude?\nFolder: P").stray).toBe("Folder: P"); expect(block("question: Q\nFolder: P").scope?.folders).toEqual(["P"]); });
  it("alone are no question: 0.6.0 would ask them of the whole vault", () => { expect(() => block("folder: A")).toThrow(/question:/); });
});

describe("a folder", () => {
  const v = vault({ "Projects/A/1.md": {}, "Projects/A/In/2.md": {}, "Projects/A old/3.md": {}, "Work/4.md": {}, "Queries/5.md": {} }, ["Empty"], ["Queries"]);
  it("holds its own notes and those of the folders in it, and no folder whose name begins the same", () => {
    expect(v.found({ folders: ["Projects/A"] })).toEqual(["Projects/A/1.md", "Projects/A/In/2.md"]); expect(v.look({ folders: ["Projects/A"] })).toMatchObject({ of: 4, remarks: [] });
    expect(v.found({ folders: ["/Projects/A/"] })).toHaveLength(2); expect(v.found({ folders: ["Projects/A", "Work"] })).toHaveLength(3);
  });
  it("is found in other capitals, under its real name", () => { expect(v.found({ folders: ["projects/a"] })).toHaveLength(2); expect(v.scopes.words({ folders: ["projects/a"], tags: [], periods: [] })).toContain("“Projects/A”"); });
  it("is the one with these capitals when there are two", () => { const two = vault({ "Work/1.md": {}, "work/2.md": {} }); expect(two.found({ folders: ["work"] })).toEqual(["work/2.md"]); expect(two.found({ folders: ["WORK"] })).toHaveLength(2); });
  it("is found when the same letters are written in another way", () => { expect(vault({ "Caf\u00e9/1.md": {} }).found({ folders: ["Cafe\u0301"] })).toHaveLength(1); });
  it("that does not exist gives no notes, and says so", () => {
    expect(v.look({ folders: ["Nowhere"] })).toMatchObject({ notes: new Set(), remarks: ["There is no folder “Nowhere”."] });
    expect(v.look({ folders: ["In"] }).remarks[0]).toBe("There is no folder “In”. Do you mean “Projects/A/In”?");
    expect(v.look({ folders: ["Work, Projects/A"] }).remarks[0]).toContain("Write each folder on its own line");
    expect(v.look({ folders: ["Nowhere", "Work"] })).toMatchObject({ notes: new Set(["Work/4.md"]), remarks: ["There is no folder “Nowhere”."] });
  });
  it("without a name, or the whole vault, gives no notes and says so", () => { for (const folder of ["", "/"]) { const seen = v.look({ folders: [folder] }); expect(seen.notes.size).toBe(0); expect(seen.remarks[0]).toMatch(/^The line “folder:/); } });
  it("with nothing to search says why", () => { expect(v.look({ folders: ["Empty"] }).remarks[0]).toContain("“Empty” has no notes"); expect(v.look({ folders: ["Queries"] }).remarks[0]).toContain("Skip folders"); });
  it("that was renamed says its new name, also when a folder above it was renamed", () => {
    const now = vault({ "New/In/1.md": {} }); now.scopes.renamed("Old", "Mid"); now.scopes.renamed("Old/In", "Mid/In"); now.scopes.renamed("Mid/In", "New/In");
    expect(now.look({ folders: ["Old/In"] })).toMatchObject({ notes: new Set(), remarks: ["There is no folder “Old/In”. It was renamed to “New/In”."] });
    expect(now.look({ folders: ["old/IN"] }).remarks).toEqual(["There is no folder “old/IN”. It was renamed to “New/In”."]);
  });
});

describe("a tag", () => {
  const v = vault({ "1.md": { tags: [{ tag: "#Garden" }] }, "2.md": { frontmatter: { tags: "garden/roses, x" } }, "3.md": { tags: [{ tag: "#gardens" }] }, "4.md": {}, "5.md": null });
  it("counts in any capitals, with its children, in the text and in the properties", () => { expect(v.found({ tags: ["#garden"] })).toEqual(["1.md", "2.md"]); expect(v.found({ tags: ["GARDEN"] })).toHaveLength(2); expect(v.found({ tags: ["garden/roses, gardens"] })).toEqual(["2.md", "3.md"]); });
  it("that no note has says so, and one without a name too", () => { expect(v.look({ tags: ["weed"] }).remarks).toContain("No note has the tag #weed."); expect(v.look({ tags: ["#"] })).toMatchObject({ notes: new Set() }); expect(v.look({ tags: [""] }).remarks[0]).toMatch(/^The line “tag:/); });
  it("may have a remark after it", () => { const w = vault({ "1.md": { tags: [{ tag: "#budget" }] }, "2.md": { tags: [{ tag: "#this" }] } }); expect(w.found({ tags: ["#budget # only this"] })).toEqual(["1.md"]); expect(w.scopes.words({ folders: [], tags: ["#budget # only this"], periods: [] })).toBe("with the tag #budget"); expect(w.look({ tags: ["# budget"] }).remarks[0]).toMatch(/names no tag/); });
  it("that only a skipped note has is told apart from one that no note has", () => { const w = vault({ "1.md": {}, "Old/2.md": { tags: [{ tag: "#old/x" }] } }, [], ["Old"]); expect(w.look({ tags: ["old", "none"] }).remarks).toEqual(["The tag #old is only in notes that are not searched: questions, saved selections and the folders in Skip folders.", "No note has the tag #none."]); });
  it("counts the notes that Obsidian has not read yet", () => { expect(v.look({ tags: ["garden"] }).unread).toBe(1); expect(v.look({}).unread).toBe(0); });
});

describe("the date of a note", () => {
  it.each([["Journal/2025-03-14.md", {}, "2025-03-14", "name"], ["20250314.md", {}, "2025-03-14", "name"], ["202503141530 Idea.md", {}, "2025-03-14", "name"], ["2025.03.14 Walk.md", {}, "2025-03-14", "name"],
    ["2025-02-30 then 2025-03-14.md", {}, "2025-03-14", "name"], ["A.md", { date: "2025-03-14T23:59:00Z" }, "2025-03-14", "date"], ["A.md", { Date: "[[Journal/2025-03-14|then]]" }, "2025-03-14", "date"], ["A.md", { date: 20250314 }, "2025-03-14", "date"],
    ["2024-01-01.md", { date: "2025-03-14" }, "2025-03-14", "date"], ["2025-03-14.md", { created: "2025-04-01" }, "2025-03-14", "name"], ["A.md", { "Date created": "2025-03-14" }, "2025-03-14", "created"], ["A.md", { created_at: "2025-03-14 10:00" }, "2025-03-14", "created"],
    ["A.md", { date: "1848-02-24", created: "2025-04-02" }, "1848-02-24", "date"], ["1848-02-24 Paris.md", { created: "2025-04-02" }, "1848-02-24", "name"], ["A.md", { date: "2025/03/14", created: "2024-01-05" }, "2025-03-14", "date"], ["A.md", { date: "2025.3.4" }, "2025-03-04", "date"],
    ["A.md", { date: "14/03/2025" }, "2025-03-14", "date"], ["A.md", { date: "03.14.2025" }, "2025-03-14", "date"], ["A.md", { date: "03/03/2025" }, "2025-03-03", "date"], ["A.md", { date: ["2025-03-14", "2025-03-20"] }, "2025-03-14", "date"], ["A.md", { date: "2025-03-14/2025-03-16" }, "2025-03-14", "date"],
    ["2025-03-14.md", { date: "" }, "2025-03-14", "name"], ["A.md", { date: null, created: "2025-03-14" }, "2025-03-14", "created"], ["A.md", { date: [null, " "], created: "2025-03-14" }, "2025-03-14", "created"], ["A.md", { created: "soon", "creation date": "2025-03-14" }, "2025-03-14", "created"]])("%s with %j is %s, from %s", (path, properties, day, from) => { expect(dayOf(path, properties)).toEqual({ day, from }); });
  it.each([["A.md", {}], ["2025-03 Month.md", {}], ["Call 120250314.md", {}], ["2025-13-14.md", {}], ["2025-03.14.md", {}], ["12345678.md", {}], ["2025-03-14/A.md", {}], ["A.md", { modified: "2025-03-14" }], ["A.md", { date: null }]])("%s with %j is not known", (path, properties) => { expect(dayOf(path, properties)).toBeUndefined(); });
});

describe("a date that cannot be read", () => {
  it.each([["03/04/2025", "date: 03/04/2025"], ["3.4.2025", "date: 3.4.2025"], ["14 March 2025", "date: 14 March 2025"], ["2025-02-30", "date: 2025-02-30"], ["2025-03", "date: 2025-03"], [2025, "date: 2025"], [1742000000, "date: 1742000000"], [true, "date: true"], [{ "{date}": null }, 'date: {"{date}":null}'], [["soon", "2025-03-14"], "date: soon"], ["99/99/2025", "date: 99/99/2025"], ["x".repeat(200), `date: ${"x".repeat(59)}…`]])("%j decides, and nothing takes its place", (date, unclear) => {
    expect(dayOf("2025-03-14.md", { date, created: "2025-03-14" })).toEqual({ unclear });
  });
  it("in “created” counts only when nothing else says it", () => { expect(dayOf("A.md", { created: "03/04/2025" })).toEqual({ unclear: "created: 03/04/2025" }); expect(dayOf("2025-03-14.md", { created: "03/04/2025" })).toEqual({ day: "2025-03-14", from: "name" }); });
  it("is listed with what stands there, in every period, and not among the notes without a date", () => {
    const v = vault({ "A.md": { frontmatter: { date: "03/04/2025", created: "2025-03-14" } }, "B.md": {}, "C.md": { frontmatter: { date: "1848-02-24", created: "2025-04-02" } } });
    for (const period of ["2025", "1848"]) expect(v.look({ periods: [period] })).toMatchObject({ unclear: [{ path: "A.md", says: "date: 03/04/2025" }], undated: ["B.md"] });
    expect(v.found({ periods: ["2025"] })).toEqual([]); expect(v.found({ periods: ["1848"] })).toEqual(["C.md"]); expect(v.look({ tags: ["x"] }).unclear).toEqual([]);
  });
  it("is told again when it changes", () => { const v = vault({ "A.md": { frontmatter: { date: "soon" } } }); v.look({ periods: ["2025"] }); v.notes["A.md"] = { frontmatter: { date: "later" } }; expect(v.scopes.reread(v.files.get("A.md")!)).toBe(true); });
});

describe("the text of a note just before a request", () => {
  const scope = (part: Partial<Scope>) => ({ folders: [], tags: [], periods: [], ...part });
  const v = vault({ "A.md": { tags: [{ tag: "#Gold" }], frontmatter: { date: "2025-03-14" } }, "B.md": { frontmatter: { tags: "gold" } } });
  const text = (head: string, body: string) => `---\n${head}\n---\n${body}\n`;
  it.each([["the same", text("date: 2025-03-14", "#Gold x"), true], ["Windows line ends", text("date: 2025-03-14", "#Gold x").replace(/\n/g, "\r\n"), true], ["without the tag", text("date: 2025-03-14", "#lead x"), false], ["with a longer tag", text("date: 2025-03-14", "#Golden x"), false], ["with another date", text("date: 2024-03-14", "#Gold x"), false], ["with a date that cannot be read", text("date: soon", "#Gold x"), false], ["without properties", "#Gold x", false]])("decides, when Obsidian has not read it again: %s", (_name, now, fits) => {
    expect(v.scopes.holds(scope({ tags: ["gold"], periods: ["2025"] }), "A.md", [now])).toBe(fits);
  });
  it("decides about a tag in the properties, and in each text that is there", () => {
    const both = text("tags: gold", "x"), none = text("tags: lead", "x"), tag = scope({ tags: ["gold"] });
    expect(v.scopes.holds(tag, "B.md", [both])).toBe(true); expect(v.scopes.holds(tag, "B.md", [none])).toBe(false); expect(v.scopes.holds(tag, "B.md", [both, none])).toBe(false); expect(v.scopes.holds(tag, "B.md")).toBe(true);
  });
});

describe("a period", () => {
  const v = vault(Object.fromEntries(["2024-12-31", "2025-01-01", "2025-03-01", "2025-05-31", "2025-06-01", "2026-01-01", "No date"].map(name => [`${name}.md`, {}])));
  const days = (period: string) => v.found({ periods: [period] }).map(path => path.slice(0, -3));
  it.each([["2025", ["2025-01-01", "2025-03-01", "2025-05-31", "2025-06-01"]], ["2025-03", ["2025-03-01"]], ["2025-05-31", ["2025-05-31"]], ["2025-03 to 2025-05", ["2025-03-01", "2025-05-31"]], ["2025-03 – 2025-05", ["2025-03-01", "2025-05-31"]], ["From 2025-03 until 2025-05", ["2025-03-01", "2025-05-31"]],
    ["since 2025-06", ["2025-06-01", "2026-01-01"]], ["until 2024", ["2024-12-31"]], ["2025-02 to 2025-02", []]])("%s", (period, expected) => { expect(days(period)).toEqual(expected); expect(v.look({ periods: [period] }).remarks).toEqual([]); });
  it("says which notes have no date, and where the dates came from", () => { expect(v.look({ periods: ["2025"] })).toMatchObject({ undated: ["No date.md"], dates: { name: 4, date: 0, created: 0 } }); });
  it("names only the notes without a date that the other lines let in", () => { const w = vault({ "A/x.md": {}, "B/y.md": {}, "A/2025-01-01.md": {} }); expect(w.look({ folders: ["A"], periods: ["2025"] }).undated).toEqual(["A/x.md"]); });
  it.each(["", "last week", "2025-13", "2025-02-30", "25-03", "2025-3", "2025 2026"])("“%s” cannot be read, finds nothing, and says how to write it", period => { const seen = v.look({ periods: [period] }); expect(seen.notes.size).toBe(0); expect(seen.remarks[0]).toMatch(/^The line “period:.*2025-03 to 2025-05/); expect(seen.undated).toEqual([]); });
  it("that ends before it begins says so", () => { expect(v.look({ periods: ["2025-05 to 2025-03"] })).toMatchObject({ notes: new Set(), remarks: ["The period “2025-05 to 2025-03” ends before it begins."] }); });
  it("can be two", () => { expect(v.found({ periods: ["2024", "2026"] })).toHaveLength(2); });
});

describe("lines together", () => {
  it("must all fit", () => { const v = vault({ "A/2025-01-01.md": { tags: [{ tag: "#x" }] }, "A/2025-01-02.md": {}, "B/2025-01-01.md": { tags: [{ tag: "#x" }] }, "A/2024-01-01.md": { tags: [{ tag: "#x" }] } }); expect(v.found({ folders: ["A"], tags: ["x"], periods: ["2025"] })).toEqual(["A/2025-01-01.md"]); });
  it("give the same answer for one note as for all", () => { const v = vault({ "A/2025-01-01.md": {}, "A/x.md": {}, "B/2025-01-01.md": {}, "A/y.md": null }); const scope = { folders: ["a"], tags: [], periods: ["2025"] }, all = v.scopes.look(scope).notes; for (const path of v.files.keys()) expect(v.scopes.holds(scope, path)).toBe(all.has(path)); expect(v.scopes.holds(scope, "A/gone.md")).toBe(false); });
  it("keep the same set while nothing changed, and tell when a note goes in or out", () => {
    const v = vault({ "A.md": {}, "B.md": {} }), scope = { folders: [], tags: ["x"], periods: [] }, first = v.scopes.look(scope).notes; expect(v.scopes.look(scope).notes).toBe(first);
    expect(v.scopes.reread(v.files.get("A.md")!)).toBe(false); v.notes["A.md"] = { tags: [{ tag: "#x" }] }; expect(v.scopes.reread(v.files.get("A.md")!)).toBe(true); expect(v.scopes.look(scope).notes).toEqual(new Set(["A.md"])); expect(v.scopes.reread(v.files.get("A.md")!)).toBe(false);
  });
});
