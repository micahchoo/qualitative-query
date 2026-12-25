// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import { notesOf, selectedIn } from "../src/selected-words";
import { stateOf } from "../src/tries";
import { newWording } from "../src/wording";
import { openTry, wait } from "./open-try";
import { jev, store } from "./sending";
import { clearNet, net } from "./wire";

// These ask what is sent, not how fast. The computer that checks a release is about 2.5 times slower.
vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => { document.body.replaceChildren(); clearNet(); });

const NOTES: Record<string, string> = {
  "Page.md": "---\ntags: a\n---\nMine is **bold** and [[Diary/Ann|her name]], %%not shown%% then[^one].\n\n![[Shown]]\n\n> [!note] Callout\n> Word &amp; word.\n\n[^one]: The foot.\n",
  "Shown.md": "Shown words.\n\n![[Diary/Ann#Part]]\n", "Diary/Ann.md": "#private\n\n# Part\nAnn left me.\n", "Page two.md": "Other.\n",
};
const files = new Map(Object.keys(NOTES).map(path => [path, Object.assign(new TFile(), { path })]));
const app = { vault: { getAbstractFileByPath: (path: string) => files.get(path) ?? null }, metadataCache: { getFirstLinkpathDest: (path: string) => files.get(path) ?? files.get(`${path}.md`) ?? null } } as unknown as App;
const texts = { read: async (file: TFile) => [NOTES[file.path]] };
const PAGE = `<div class="inline-title">Page</div><p id="own">Mine is <strong>bold</strong> and <a class="internal-link" data-href="Diary/Ann">her name</a>, then<sup class="footnote-ref"><a class="footnote-link">[1]</a></sup>.</p>
<div class="internal-embed markdown-embed" src="Shown"><p id="shown">Shown words.</p><div class="internal-embed" src="Diary/Ann#Part"><p id="ann">Ann left me.</p></div></div>
<div class="callout"><p id="callout">Word &amp; word.</p></div><div class="block-language-dataview"><p id="list">bold</p></div><p id="made">Ann left me.</p>
<div class="internal-embed" src="Gone"><p id="gone">bold</p></div>
<div class="block-language-qualitative-query"><button id="ours">Save passages</button><div data-qq-note="Diary/Ann.md"><p id="row">Ann left me.</p></div></div>`;

/** The notes of what is selected from the start of one element to the end of another. */
async function select(from: string, to = from, cut = 0) {
  const root = document.body.appendChild(document.createElement("div")), range = document.createRange(), selection = document.getSelection()!;
  root.innerHTML = PAGE;
  range.setStart(root.querySelector(from)!.firstChild!, cut); range.setEnd(root.querySelector(to)!, root.querySelector(to)!.childNodes.length);
  selection.removeAllRanges(); selection.addRange(range);
  const { words, pieces } = selectedIn(root);
  return { words, notes: await notesOf(pieces, "Page.md", app, texts, path => path.startsWith("Diary/")) };
}

it.each<[string, string, string, string[] | undefined]>([
  ["the title of the page", ".inline-title", ".inline-title", ["Page.md"]],
  ["words with a sign for a letter", "#callout", "#callout", ["Page.md"]],
  ["words with a link to a private note", "#own", "#own", ["Page.md", "Diary/Ann.md"]],
  ["an embed", "#shown", "#shown", ["Page.md", "Shown.md"]],
  ["an embed in an embed", "#ann", "#ann", ["Page.md", "Shown.md", "Diary/Ann.md"]],
  ["own words and an embed", "#own", "#shown", ["Page.md", "Diary/Ann.md", "Shown.md"]],
  ["a passage in an answer", "#row", "#row", ["Page.md", "Diary/Ann.md"]],
  ["a list that another plugin draws, also with a word of the page", "#list", "#list", undefined],
  ["words that the page does not have", "#made", "#made", undefined],
  ["an embed of a note that is not there", "#gone", "#gone", undefined],
  ["a button", "#ours", "#ours", undefined],
])("knows the notes of %s", async (_name, from, to, notes) => { expect((await select(from, to)).notes).toEqual(notes); });

it("takes a part of a word, and nothing outside the page", async () => {
  expect(await select("#shown", "#shown", 3)).toEqual({ words: "wn words.", notes: ["Page.md", "Shown.md"] });
  const other = document.body.appendChild(document.createElement("div")); expect(selectedIn(other)).toEqual({ words: "", pieces: [] });
});

// Random notes: a page that shows a note that shows a note. The signs of the private one stand in no other note.
const SEEN = ["a", "Ω", "7", "→", "⠓", "🙂", "é", "ك", "“", "½", "&hearts;", "?", "yes", "👩‍👧"], SECRET = ["😭", "💔", "👩‍❤️‍👩", "♀", "⠞⠑", "أخي", "٣", "zz9", "x̂", "\\[\\", "‽", "🇮🇱", "𝔷", "¬"];
it("knows of each sign that is selected from which note it comes", async () => {
  let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n, few = (list: string[]) => Array.from({ length: 1 + rnd(4) }, () => list[rnd(list.length)]).join(rnd(2) ? " " : "");
  const html = (text: string) => text.replace(/\\(.)/g, "$1").replace(/\\$/, ""), kinds = { private: 0, public: 0 };
  for (let i = 0; i < 1200; i++) {
    const own = few(SEEN), end = few(SEEN), shown = few(SEEN), secret = few(SECRET), notes: Record<string, string> = { "P.md": `${own}\n\n![[S]]\n\n${end}\n`, "S.md": `**${shown}**\n\n![[D]]\n`, "D.md": `${secret}\n` };
    const of = new Map(Object.keys(notes).map(path => [path, Object.assign(new TFile(), { path })])), vault = { vault: { getAbstractFileByPath: (path: string) => of.get(path) ?? null }, metadataCache: { getFirstLinkpathDest: (path: string) => of.get(`${path}.md`) ?? null } } as unknown as App;
    const root = document.createElement("div"); document.body.replaceChildren(root);
    root.innerHTML = `<p>${own}</p><div class="internal-embed" src="S"><p><strong>${shown}</strong></p><div class="internal-embed" src="D"><p>${html(secret)}</p></div></div><p>${end}</p>`;
    const nodes: Text[] = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
    const range = document.createRange(), at = rnd(4), to = at + rnd(4 - at); range.setStart(nodes[at], rnd(nodes[at].length)); range.setEnd(nodes[to], nodes[to].length); if (range.collapsed) continue;
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    const { words, pieces } = selectedIn(root), known = await notesOf(pieces, "P.md", vault, { read: async (file: TFile) => [notes[file.path]] }, path => path === "D.md"), secretIn = at <= 2 && to >= 2 && nodes[2].data.slice(at === 2 ? range.startOffset : 0).trim() !== "";
    if (secretIn) { kinds.private++; expect(known === undefined || known.includes("D.md"), words).toBe(true); } else if (words.trim()) { kinds.public++; expect(known, `${words} | ${own} | ${shown}`).toBeDefined(); }
  }
  expect(kinds.private).toBeGreaterThan(400); expect(kinds.public).toBeGreaterThan(400);
});
it("takes signs that no note has for words from nowhere", async () => {
  const known = async (...shown: string[]) => (await notesOf(shown.map(text => ({ text, holders: [], foreign: false })), "Page.md", app, { read: async () => ["Yes, *it* is\\* 🙂 &hearts; a_b.\n\n> ```\n> });\n> });\n> ```\n\n[[Page two#Part]]"] }, () => false)) !== undefined;
  for (const text of ["Yes, it is* 🙂 ♥ a_b.", "🙂", "♥", ",", "});\n});", "Page two > Part"]) expect(await known(text), text).toBe(true);
  for (const text of ["Yes 😭", "it is* 🙂🙂", "→", ":-(", "Yes!", "🙂 ♥ ♥"]) expect(await known(text), text).toBe(false);
});

const VAULT = { "Notes/A.md": "The purse was empty .9\n", "Notes/Mine.md": "Purse words.\n", "Notes/Ann.md": "#private\n\nMine.\n" };
const tried = async (from: string[] | undefined) => {
  const v = await openTry(VAULT, { client: jev(), cache: store() }), open = async (state: unknown) => { v.tried = await v.tab(state); await v.answered(); };
  await open(stateOf(newWording({ question: "purse" }), "", v.privacy.origins.beginAll(from)));
  return { v, open, sent: async () => { const many = net.bodies.length; await wait(600); if (v.act("send")) await wait(400); return net.bodies.length - many; } };
};
it("sends words of several notes only while each of them is public", async () => {
  const { v, sent } = await tried(["Notes/A.md", "Notes/Mine.md"]); expect(await sent()).toBeGreaterThan(0);
  v.write("Notes/Mine.md", "#private\n\nPurse words.\n"); v.type("purse empty"); await v.answered(); expect(await sent()).toBe(0); expect(v.answer().textContent).toContain("Notes/Mine.md, which is private");
});
it.each<[string, string[] | undefined, string]>([["one of its notes is private", ["Notes/A.md", "Notes/Ann.md"], "Notes/Ann.md, which"], ["nobody knows the note", undefined, "does not show from which note"]])("sends nothing when %s, also after a restart, and in version 0.11.0", async (_name, from, why) => {
  const { v, open, sent } = await tried(from); expect(await sent()).toBe(0); expect(v.answer().textContent).toContain(why);
  const state = JSON.parse(JSON.stringify(v.tried.getState())) as { tries: Array<{ from: string }> }; expect(state.tries[0].from).toBe("");
  await v.tried.close(); await open(state); expect(await sent()).toBe(0);
});
