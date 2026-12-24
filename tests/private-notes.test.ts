import { describe, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import { markOf, PrivateNotes, withMark } from "../src/private-notes";

const note = (properties: string, body = "Text.") => `---\n${properties}\n---\n${body}\n`;
const hex = (c: string, digits: number): string => c.charCodeAt(0).toString(16).padStart(digits, "0");
describe("the mark", () => {
  it.each([
    ["a tag in its own line", "#private\n\nText."], ["a tag in a sentence", "I was ill. #private"], ["capitals", "Text #PRIVATE"], ["a longer tag", "#private/health"], ["a tag with more after it", "#private-client"],
    ["a tag in a comment", "Text %%#private%%"], ["a tag in code", "```\n#private\n```"], ["a tag with an emoji", "#private🔒"], ["a tag that touches a bracket", "(#private)"], ["Windows line ends", "Text\r\n#Private\r\n"],
    ["one tag in the properties", note("tags: private")], ["a tag among others", note("tags: [health, private]")], ["a list", note("tags:\n  - health\n  - Private")], ["quotes", note('tags: "private"')], ["a # and quotes", note("tags: ['#private']")],
    ["a nested tag", note("tags: private/health")], ["true", note("private: true")], ["yes", note("private: yes")], ["nothing after it", note("private:")], ["quoted true", note('"Private": "True"')], ["false that is on the next line", note("private:\n  false")],
    ["another name", note("visibility: private")], ["a flow map", note("{tags: [private]}")], ["no space", note("tags:private")], ["tabs", note("tags:\n\t- private")], ["two values after a merge", note("private: true\nprivate: false")],
    ["two values, the other way", note("private: false\nprivate: true")], ["properties that are not closed", "---\ntags: private\n\nText."], ["an empty line before them", `\n${note("tags: private")}`], ["a byte order mark", `\uFEFF${note("tags: private")}`],
    ["spaces after the line", "--- \ntags: private\n--- \nText."], ["properties closed by dots", "---\ntags: private\n...\nText."], ["Windows line ends in properties", "---\r\ntags:\r\n- private\r\n---\r\nText."],
    ["a merge that was not finished", "<<<<<<< HEAD\ntags: [a]\n=======\ntags: [private]\n>>>>>>> other\nText."], ["a merge inside the properties", "---\ntitle: x\n<<<<<<< HEAD\n---\n=======\ntags: private\n---\n>>>>>>> b\n"], ["broken quotes", note('title: "open\ntags: private')],
  ])("is seen as %s", (_name, text) => { expect(markOf("Notes/A.md", text)).toBeTruthy(); });
  it.each([
    ["the last part of a nested tag", "#diary/private\n\nText."], ["a nested tag in a sentence", "Text #work/private here."], ["the middle of a tag", "#journal/private/2026"], ["the end of a tag", "#my-private"], ["a tag with an emoji first", "#🔒private"],
    ["letters that look the same with a soft hyphen", "#pri\u00ADvate"], ["a word joiner", "#priv\u2060ate"], ["wide letters", "#ｐｒｉｖａｔｅ"], ["a dotted capital I", "#PRİVATE"], ["a character that falls apart into a space", "#a\u00A8private"],
    ["after an indented --- in a text", note("summary: |\n  Morning\n  ---\n  Evening\ntags: private")], ["after an indented ... in a text", note("summary: |\n  Morning\n  ...\n  Evening\ntags: private")], ["after ... at the margin", note("title: a\n...\ntags: private")], ["after a quoted text over lines", note('summary: "one\n\n  ---\n\n  two"\nprivate: true')],
    ["after a line that only looks like the end", note("a: 1\n---\u00A0\ntags: private")], ["after a wide line", note("a: 1\n－－－\ntags: private")], ["as an escape", note('tags: ["priv\\u0061te"]')], ["as an escape beside a false", note('private: false\ntags: ["priv\\u0061te"]')], ["no, with more after it", note("private: no\n  one may read this")],
  ])("is seen as %s", (_name, text) => { expect(markOf("Notes/A.md", text)).toBeTruthy(); });
  it.each([
    ["the long escape", note('tags: ["\\U00000070rivate"]')], ["the long escape in a name", note('"\\U00000070rivate": yes')], ["the long escape with capitals", note('a: "\\U0000006DY-pr\\u0069v\\x61te"')], ["a text that only says false", note("summary: |\n  private: false")], ["false with more behind it", note("private: false#x")], ["quotes that do not agree", note("private: 'false\"")],
    ["a name with an odd space", note("private:\u00A0false")], ["a list with one that is not a no", note("private:\n  - false\n  - yes")], ["a list that goes on", note("private:\n  - false\n    or not")], ["a false that goes on over a backslash", note("private: \\\nfalse")], ["a list item that goes on with a dash", note("private:\n - false\n  - no")], ["a word that goes on after an empty line", note('tags: "pri\\\n\n  vate"')], ["false inside a text in quotes", note('summary: "one\nprivate: false\ntwo"')], ["false inside a text in single quotes", note("a: x\n\"b\": 'it''s\nprivate: false\ntwo'")], ["false inside a text with a type", note('a: !!str "one\nprivate: false\ntwo"')], ["an empty list item", note("private:\n  -")],
  ])("is seen as %s", (_name, text) => { expect(markOf("Notes/A.md", text)).toBeTruthy(); });
  it("is seen in each way that YAML can write its letters", () => {
    const ways = [(c: string) => c, (c: string) => c.toUpperCase(), (c: string) => `\\x${hex(c, 2)}`, (c: string) => `\\u${hex(c, 4)}`, (c: string) => `\\U${hex(c, 8)}`, (c: string) => `\\U${hex(c.toUpperCase(), 8).toUpperCase()}`, (c: string) => `\\\n  ${c}`];
    for (let seed = 1; seed < 3000; seed++) { let left = seed * 7919; const word = [..."private"].map(c => { const way = ways[left % ways.length]; left = Math.floor(left / ways.length) + seed; return way(c); }).join(""); for (const text of [`tags: ["${word}"]`, `"${word}": x`, `a: {b: "x ${word}"}`]) expect(markOf("Notes/A.md", note(text)), text).toBeTruthy(); }
  });
  it.each([["a list, as the property editor writes it", "private:\n  - false"], ["a list at the margin", 'private:\n- "no"\ntags: x'], ["a short list", "private: [false]"], ["a list that is quoted", 'private: ["false"] # no']])("is not false in %s, and that opens the note", async (_name, properties) => {
    expect(markOf("Notes/A.md", note(properties))).toBeUndefined(); const v = vault({ "Notes/A.md": note(properties), "Notes/P.md": "#private" }); expect(await v.kept("[[P]]")).toBeUndefined();
  });
  it.each(["private:", "private: # later", 'private: ""', "private: []", "private: null", "tags: x\nprivate:\nmood: calm"])("tells what to do when its property has no value: %s", properties => { expect(markOf("Notes/A.md", note(properties))).toMatch(/has no value.*write false/); });
  it("does not say so when something else is the mark too", () => { expect(markOf("Notes/A.md", note("private:\ntags: private"))).toBe("the properties of the note say private"); });
  it("is named as a person wrote it", () => { expect(markOf("Notes/A.md", "%%#Diary/private%%")).toBe("the note has #Diary/private"); expect(markOf("Notes/A.md", "(#private🔒).")).toBe("the note has #private🔒"); });
  it("is a folder name that looks the same", () => { expect(markOf("Priv\u00ADate/A.md", "Text.")).toContain("folder"); });
  it.each([["the word in the text", "My private life."], ["false", note("private: false")], ["no", note("private: no")], ["quoted false and a comment", note('Private: "False" # for now')], ["is_private", note("is_private: false")], ["false after quotes of all kinds", note("title: don't\na: 'it''s'\nb: [\"x\", 'y']\nc: \"a \\\" b\"\nprivate: false")], ["other properties", note("tags: [health]")], ["the word below the properties", note("tags: x", "private")], ["a heading", "# Private"]])("is not %s", (_name, text) => { expect(markOf("Notes/A.md", text)).toBeUndefined(); });
  it("is a folder with the word in its name, at any depth, and not the name of the note", () => {
    for (const path of ["Private/A.md", "Life/private notes/2024/A.md", "_PRIVATE/A.md"]) expect(markOf(path, "Text.")).toContain("folder");
    expect(markOf("Notes/Private equity.md", "Text.")).toBeUndefined();
  });
});
describe("marking a note", () => {
  it.each([["Text.\n", "#private\n\nText.\n"], ["", "#private\n\n"], ["# Title\r\n\r\nText.", "#private\r\n\r\n# Title\r\n\r\nText."], ["\uFEFFText.", "\uFEFF#private\n\nText."],
    ["---\na: 1 # kept\n---\nText.", "---\na: 1 # kept\n---\n#private\n\nText."], ["---\na: 1\n---", "---\na: 1\n---\n#private\n\n"], ["---\na: 1\n\nText.", "---\na: 1\n\nText.\n\n#private\n"]])("puts one line in %j, and changes nothing else", (before, after) => {
    expect(withMark("Notes/A.md", before)).toBe(after); expect(markOf("Notes/A.md", after)).toBeTruthy(); expect(withMark("Notes/A.md", after)).toBe(after);
  });
});

/** A vault of notes that a test can change. `obsidian` is what Obsidian itself read in a note. */
function vault(notes: Record<string, string>, obsidian: Record<string, unknown> = {}) {
  const files = new Map<string, TFile>(), text = new Map<string, string>(), typed = new Map<string, string>(), unreadable = new Set<string>();
  const write = (path: string, value: string) => { text.set(path, value); if (!files.has(path)) files.set(path, new (TFile as unknown as new (path: string) => TFile)(path)); privacy?.changed(path); };
  const read = async (file: TFile) => { if (unreadable.has(file.path)) throw new Error("locked"); return [text.get(file.path)!, ...typed.has(file.path) ? [typed.get(file.path)!] : []]; };
  let privacy: PrivateNotes | undefined;
  const app = { vault: { getMarkdownFiles: () => [...files.values()].filter(file => file.extension === "md"), getAbstractFileByPath: (path: string) => files.get(path) ?? null }, metadataCache: { getFileCache: ({ path }: TFile) => obsidian[path] ?? null, getFirstLinkpathDest: (link: string) => [...files.values()].find(({ path }) => path === link || path === `${link}.md` || path.endsWith(`/${link}.md`) || path.endsWith(`/${link}`)) ?? null } } as unknown as App;
  for (const [path, value] of Object.entries(notes)) write(path, value);
  privacy = new PrivateNotes(app, { read, unsaved: path => typed.get(path) });
  return { privacy, write, obsidian, file: (path: string) => files.get(path)!, typed, unreadable, remove: (path: string) => { files.delete(path); text.delete(path); }, kept: async (words: string, path = "Notes/A.md") => { await privacy!.look(); return privacy!.passage(path, words); }, why: async (words: string, path = "Notes/A.md") => { await privacy!.look(); return privacy!.passage(path, words)?.why; } };
}

describe("a canvas as context", () => {
  const board = (nodes: object[], more = {}) => JSON.stringify({ nodes, edges: [], ...more }), card = (text: string) => ({ type: "text", text }), shows = (file: string) => ({ type: "file", file });
  const others = { "Notes/A.md": "Nothing here.", "Health/Diary.md": "#private\n\nThe doctor said on Tuesday that the pain in my left knee will stay.", "Private/scan.png": "", "Other.canvas": board([shows("Health/Diary.md")]), "Fine.canvas": board([shows("Notes/A.md"), shows("Board.canvas")]) };
  const ask = (text: string, path = "Board.canvas") => vault({ ...others, [path]: text }).privacy.question({ question: "What?", criteria: { mode: "generic" }, contextPaths: [path] }, text, []);
  it.each([["no card", "{}"], ["nothing", ""], ["cards that are not private", board([card("My private life\nand [[A]]"), shows("Notes/A.md"), shows("Fine.canvas"), { type: "group", label: "Private" }])]])("works with %s", async (_name, text) => { expect(await ask(text)).toBeUndefined(); });
  it.each<[string, string, RegExp]>([
    ["the mark in a card", board([card("x"), card("One\n\n#diary/private")]), /has a card with the mark/], ["the mark as an escape of JSON", board([card("x")]).replace('"x"', '"\\u0023\\u0070rivate"'), /has a card with the mark/], ["properties in a card", board([card("---\nprivate: yes\n---\nx")]), /has a card with the mark/], ["the mark at an edge", board([], { edges: [{ label: "#private" }] }), /has a card with the mark/],
    ["the mark in its own properties", board([], { metadata: { frontmatter: { tags: ["private"] } } }), /has the mark/], ["a private note in a card", board([shows("Health/Diary.md")]), /shows Health\/Diary.md, which is private/], ["a file of a private folder", board([shows("Private/scan.png")]), /Private\/scan.png, which is private/], ["one that is not there", board([shows("Private/gone.md")]), /which is private/],
    ["a canvas in a card that shows one", board([shows("Other.canvas")]), /Other.canvas/], ["a link to a private note", board([card("See\n[[Diary]]")]), /links to Health\/Diary.md, which is private/], ["words of one", board([card("So\nthe doctor said on Tuesday that the pain")]), /repeats words of Health\/Diary.md/], ["broken text", '{"nodes":[', /could not be read/],
  ])("is held with %s", async (_name, text, why) => { const kept = await ask(text); expect(kept?.why).toMatch(why); expect(kept).toMatchObject({ marked: true }); expect(kept!.why).toContain("its context canvas, Board.canvas,"); });
  it("is held in a private folder", async () => { expect((await ask("{}", "Private/Board.canvas"))?.why).toContain("its folder is"); });
  it("is looked at like a note when it is another file", async () => { expect(await ask("some words", "a.txt")).toBeUndefined(); expect((await ask("some #private words", "a.txt"))?.why).toContain("has the mark"); });
});
describe("the promise: a note that is marked", () => {
  it("is private when only Obsidian sees the mark, and as soon as it does", async () => {
    const v = vault({ "Notes/A.md": "x", "Notes/B.md": "y" }, { "Notes/A.md": { tags: [{ tag: "#x/Private" }] } });
    expect(await v.kept("x")).toEqual({ why: "Obsidian shows the tag #x/Private in it", marked: true }); expect(await v.kept("y", "Notes/B.md")).toBeUndefined();
    v.obsidian["Notes/B.md"] = { frontmatter: { a: [{ b: "my private life" }] } }; expect(v.privacy.passage("Notes/B.md", "y")?.marked).toBe(true); expect(v.privacy.reread("Notes/B.md")).toBe(true); expect(v.privacy.reread("Notes/Gone.md")).toBe(false);
    v.obsidian["Notes/B.md"] = { frontmatter: { private: false } }; expect(await v.kept("y", "Notes/B.md")).toBeUndefined(); expect(v.privacy.reread("Notes/B.md")).toBe(false);
  });
  it.each([[{ private: null }, true], [{ private: "no" }, false], [{ private: "no one may read this" }, true], [{ is_private: 0 }, false], [{ "Private notes": false }, true], [{ private: [] }, true], [{ private: [false] }, false], [{ private: ["no", "x"] }, true], [{ position: { start: { line: 1 } } }, false]])("Obsidian shows %j: %s", async (frontmatter, is) => {
    expect(Boolean(await vault({ "Notes/A.md": "x" }, { "Notes/A.md": { frontmatter } }).kept("x"))).toBe(is);
  });
  it("is private when only the text of this moment says so", async () => {
    const v = vault({ "Notes/A.md": "x" }); await v.privacy.look(); expect(v.privacy.passage("Notes/A.md", "x", ["x", "x #private"])?.marked).toBe(true); expect(v.privacy.passage("Notes/A.md", "x", ["x"])).toBeUndefined();
  });
  it("counts as private when nothing of it could be read", async () => {
    const v = vault({ "Notes/A.md": "x" }), asked = { question: "What?", criteria: { mode: "generic" as const }, contextPaths: ["Notes/A.md"] }; expect(await v.privacy.question(asked, "x", [])).toBeUndefined();
    v.unreadable.add("Notes/A.md"); expect((await v.privacy.question(asked, "x", []))?.why).toContain("could not be read"); v.privacy.changed("Notes/A.md"); v.remove("Notes/A.md"); await v.privacy.look(); v.write("Notes/A.md", "x"); expect(await v.why("x")).toContain("could not be read"); expect(await v.why("x", "Notes/Gone.md")).toContain("could not be read");
  });
  it("is private from the press on, while the mark is being written, and not when that fails", async () => {
    const v = vault({ "Notes/A.md": "x", "Notes/B.md": "y" }), file = v.file("Notes/B.md"); await v.privacy.look(); let done!: () => void; const wait = new Promise<void>(resolve => { done = resolve; });
    const marked = v.privacy.mark(file, async update => { await wait; v.write("Notes/B.md", update("y")); }); expect(v.privacy.passage("Notes/B.md", "x")).toBeTruthy(); expect(v.privacy.passage("Notes/A.md", "[[B]]")).toBeTruthy(); done(); expect(await marked).toBe("the note has #private"); expect(await v.why("x", "Notes/B.md")).toContain("#private");
    v.write("Notes/B.md", "y"); await expect(v.privacy.mark(file, async () => { throw new Error("full disk"); })).rejects.toThrow("full disk"); expect(await v.why("x", "Notes/B.md")).toBeUndefined();
    await expect(v.privacy.mark(file, async () => {})).rejects.toThrow("did not stay");
  });
  it("is known to the help too when only Obsidian sees the mark", async () => {
    const v = vault({ "Notes/A.md": "x", "Notes/B.md": "one two three four five six seven eight" }, { "Notes/B.md": { tags: [{ tag: "#private" }] } }); expect((await v.kept("one two three four five six seven eight"))?.marked).toBe(false);
  });
  it("is looked for again after a look that failed", async () => {
    const v = vault({ "Notes/A.md": "x" }), list = vi.spyOn(v.privacy["app"].vault, "getMarkdownFiles").mockImplementationOnce(() => { throw new Error("busy"); }); await expect(v.privacy.look()).rejects.toThrow("busy"); list.mockRestore(); expect(await v.why("x")).toBeUndefined();
  });
  it("does not stop the others when it cannot be taken in", async () => {
    const v = vault({ "Notes/A.md": "x", "Notes/B.md": "y" }); v.write("Notes/B.md", undefined as unknown as string);
    expect(await v.why("x", "Notes/A.md")).toBeUndefined(); expect(await v.why("y", "Notes/B.md")).toContain("could not be read");
    v.write("Notes/B.md", "y"); expect(await v.why("y", "Notes/B.md")).toBeUndefined();
  });
});

const secret = "The doctor said on Tuesday that the pain in my left knee will stay.\n\nDiagnosis: torn left meniscus";
const diary = `---\naliases: [My book]\nsummary: she will tell nobody at work about the new clinic\ntags: [a, b]\nmood: calm\nplace: home\nstatus: done today\n---\n#private\n\n# What went well today\n\n${secret}\n`;
describe("the help: a passage of another note", () => {
  const notes = { "Notes/A.md": "Public.", "Health/Diary.md": diary, "Health/Open.md": "Nothing to hide here.", "Private/scan 1.png": "" };
  const read = { "Health/Diary.md": { frontmatter: { aliases: ["My book"] } }, "Notes/A.md": { links: [{ link: "Diary", original: "{{strange}}" }, { link: "Open", original: "[fine](Open)" }] } };
  it.each([
    ["repeats eight words in a row", "Someone wrote that the doctor said on Tuesday that the pain was gone."], ["repeats them in other type and lines", "> **The doctor** said\n> on _Tuesday_ THAT the\n> pain in it"], ["has them in a heading", "[Headings: Life > The doctor said on Tuesday that the pain]\nMore."],
    ["repeats them with a link in between", "The doctor said on [Tuesday](https://a.example/b_(c)) that the pain in"], ["with a link to another note in between", "The doctor said on [Tuesday](Other%20days/One%20Tuesday.md) that the pain in"], ["with a named link", "the [[Dr Who|doctor]] said on Tuesday that the pain"], ["with a footnote mark", "the doctor said[^1] on Tuesday that the pain"], ["with HTML", "the doctor<br>said on <b class=\"x\">Tuesday</b> that the pain"], ["with a mark inside a word", "the doc**tor** said on Tuesday that the pain"], ["with a soft hyphen", "the doc\u00ADtor said on Tuesday that the pain"], ["in a comment", "%%the doctor said on Tuesday that the pain%%"],
    ["repeats the value of a property", "He heard: she will tell nobody at work about the new clinic."],
    ["links to it", "See [[Diary]]."], ["embeds it", "![[Health/Diary#^abc]]"], ["links with another name", "See [[Diary|my book]]."], ["links in a table", "| [[Diary\\|my book]] | x |"], ["links as Markdown", "See [this](Health/Diary.md)."], ["links with an address", "[x](obsidian://open?vault=v&file=Health%2FDiary)"], ["links to a private folder", "See [[Private/New note]]."], ["embeds a file there", "![[Private/scan 1.png]]"], ["links to such a file as Markdown", "![](Private/scan%201.png)"],
    ["says where a link leads", "[r]: Health/Diary.md"], ["says it in brackets", "[r]: <My/../Health/Diary.md>".replace("My/../", "")], ["says it in a quote", "> [r]: Health/Diary.md"], ["links in HTML", '<a class="internal-link" href="Diary">x</a>'], ["embeds in HTML", "<embed src='Health/Diary.md'>"], ["links with the short address", "[x](obsidian://vault/my%20vault/Health/Diary)"], ["links with a plugin's address", "obsidian://adv-uri?vault=v&filepath=Health%2FDiary.md"], ["has its other name", "See [[My book]]."], ["has a link that only Obsidian sees", "x {{strange}} y"],
  ])("is held back when it %s", async (_name, words) => { const kept = await vault(notes, read).kept(words); expect(kept?.marked).toBe(false); expect(kept!.why).toMatch(/^the passage (links|repeats)/); });
  it.each([["shares fewer words", "The doctor said on Tuesday that it is fine."], ["repeats a short line", "- [ ] Diagnosis: torn left meniscus"], ["shares the heading of a template", "[Headings: What went well today]\nWork."], ["links to a public note", "[[Open]] and [[Nowhere]] and [fine](Open)"], ["links to a page of the web", "[x](https://site.org/private/page)"], ["has the names and values of properties", "tags a b mood calm place home status done today"], ["has the words in two paragraphs", "The doctor said on Tuesday\n\nthat the pain in"]])("goes when it %s", async (_name, words) => { expect(await vault(notes, read).kept(words)).toBeUndefined(); });
  it("goes when its note says private: false, but never when that note is marked too", async () => {
    const v = vault({ ...notes, "Notes/A.md": note("private: false") }); expect(await v.kept("See [[Diary]].")).toBeUndefined();
    v.write("Notes/A.md", note("x: |\n  private: false")); expect(await v.kept("See [[Diary]].")).toBeTruthy(); v.write("Notes/A.md", note("private: false", "#private")); expect((await v.kept("x"))?.marked).toBe(true);
    v.write("Notes/A.md", note("private: false")); v.typed.set("Notes/A.md", "no properties"); expect(await v.kept("See [[Diary]].")).toBeTruthy();
  });
  it("goes when the line stands in five public notes, as a line of a template does", async () => {
    const line = "Walk for thirty minutes in the solitude of the park", all = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`Daily/${i}.md`, `- [ ] ${line}`]));
    const v = vault({ ...notes, ...all, "Daily/P.md": `#private\n\n- [ ] ${line}\n- [ ] ${secret}` }); expect(await v.kept(`- [x] ${line}`)).toBeTruthy();
    v.write("Notes/A.md", `- [x] ${line}`); expect(await v.kept(`- [x] ${line}`)).toBeUndefined(); expect(await v.kept(`- [x] ${line}\n- The doctor said on Tuesday that the pain`)).toBeTruthy(); v.write("Daily/0.md", "x"); expect(await v.kept(`- [x] ${line}`)).toBeTruthy();
  });
  it("goes when it is a block of short lines that stands word for word in five public notes, and only that block goes", async () => {
    const block = "```tasks\nnot done\ndue before tomorrow\nsort by priority\n```", all = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`Daily/${i}.md`, `Day ${i}\n\n${block}\n`]));
    const v = vault({ ...notes, ...all, "Daily/P.md": `#private\n\n${block}\n\n${secret}` }); expect(await v.kept(block)).toBeTruthy();
    v.write("Notes/A.md", `> ${block.replaceAll("\n", "\n> ")} ^id\n`); expect(await v.kept(block)).toBeUndefined(); expect(await v.kept(`${block}\n\nThe doctor said on Tuesday that the pain`)).toBeTruthy(); expect(await v.kept(`${block}\nThe doctor said on Tuesday that the pain`)).toBeTruthy();
    expect(await v.kept(block.replace("tomorrow", "tomorrow and so"))).toBeUndefined(); expect(await v.kept(block.replace("\nsort", " sort"))).toBeTruthy(); v.write("Daily/0.md", "x"); expect(await v.kept(block)).toBeTruthy();
  });
  it("is found in writing without spaces", async () => {
    const v = vault({ "Notes/A.md": "x", "Private/B.md": "医生星期二说我左膝的疼痛不会消失。" }); expect(await v.why("他说:我左膝的疼痛不会消失")).toBeTruthy(); expect(await v.why("今天天气很好我们去公园")).toBeUndefined();
  });
  it("follows the private notes: marked, typed, unmarked, unreadable", async () => {
    const v = vault({ "Notes/A.md": "x", "Notes/B.md": secret }), words = "the doctor said on Tuesday that the pain"; expect(await v.why(words)).toBeUndefined();
    v.typed.set("Notes/B.md", `${secret} #private`); expect(await v.why(words)).toContain("Notes/B.md"); v.typed.delete("Notes/B.md"); expect(await v.why(words)).toBeUndefined();
    v.write("Notes/B.md", diary); expect(await v.why(words)).toBeTruthy(); v.write("Notes/C.md", diary); v.write("Notes/B.md", secret); expect(await v.why(words)).toContain("Notes/C.md");
    v.unreadable.add("Notes/C.md"); v.privacy.changed("Notes/C.md"); expect(await v.why(words)).toContain("Notes/C.md"); v.write("Notes/C.md", secret); v.unreadable.clear(); expect(await v.why(words)).toBeUndefined();
  });
  it("is still held back in the gap when a sync takes the private note away, and an old name stays known", async () => {
    const now = vi.spyOn(performance, "now"); now.mockReturnValue(0); const v = vault(notes, read); await v.privacy.look(); v.remove("Health/Diary.md"); const words = "the doctor said on Tuesday that the pain";
    expect(await v.why(words)).toBeTruthy(); expect(await v.why("See [[Diary]].")).toContain("a name of a private note");
    now.mockReturnValue(11_000); await v.privacy.look(); expect(await v.why(words)).toBeUndefined(); expect(await v.why("See [[Diary]].")).toBeTruthy(); v.write("Other/Diary.md", "public"); expect(await v.why("See [[Diary]].")).toBeUndefined(); now.mockRestore();
  });
});
