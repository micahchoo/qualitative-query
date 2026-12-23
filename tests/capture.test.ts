// @vitest-environment jsdom
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keywordRetrieval } from "../src/retrieval";
import { open, QUERY } from "./open-question";

// The capture goes to a file, and `npm run probe:batching` sends what is in that file to Jev.
const script = (name: string) => import(`../scripts/${name}.ts`);
const FENCED = "```qq\nquestion: What is solitude?\nmode: generic\n```\n";
let folder = "";
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "qq-capture-")); });
afterEach(() => { rmSync(folder, { recursive: true }); vi.unstubAllGlobals(); });

async function capture(notes: Record<string, string>) {
  const v = open(notes), { app } = v.host, search = (question: string, blocks: never[], limit: number) => keywordRetrieval(question, blocks, limit), engine = v.host.engine as unknown as { getBlocks: () => never[] };
  Object.assign(app, { plugins: { plugins: { "qualitative-query": { settings: v.host.settings, index: v.host.index, engine, retrieval: { search }, manifest: { version: "test" } } } } });
  Object.assign(app.vault, { getName: () => "test", adapter: { getBasePath: () => folder } });
  vi.stubGlobal("app", app); vi.stubGlobal("require", createRequire(join(process.cwd(), "x.js"))); await script("pipeline-capture");
  const output = join(folder, "capture.json");
  await (globalThis as unknown as { captureQualitativePipeline: (options: object) => Promise<unknown> }).captureQualitativePipeline({ queryPath: QUERY, output });
  return JSON.parse(readFileSync(output, "utf8"));
}
describe("a capture for the probe", () => {
  it("is not made of a question that has something private in it", async () => {
    await expect(capture({ [QUERY]: `#private\n\n${FENCED}`, "Notes/A.md": "Alpha solitude .9" })).rejects.toThrow(/the note that asks it, .* is private/); expect(existsSync(join(folder, "capture.json"))).toBe(false);
  });
  it("holds no private passage, also not as a candidate", async () => {
    const made = await capture({ [QUERY]: FENCED, "Notes/A.md": "Alpha solitude .9", "Notes/B.md": "#private\n\nBravo solitude .8" }); expect(made.judgements).toHaveLength(1); expect(JSON.stringify(made)).not.toContain("Bravo");
  });
});
describe("what the probe may send of a capture", () => {
  const passages = [{ path: "Notes/A.md" }, { path: "Notes/B.md" }, { path: "Private/C.md" }], made = { vaultPath: "/v", queryPath: QUERY };
  const gate = async (notes: Record<string, string>, capture: object = made) => (await script("probe-gate")).mayGo(capture, passages, (path: string) => { const text = notes[path.replace("/v/", "")]; if (text === undefined) throw new Error("gone"); return text; });
  it("is only what has no mark on the disk now", async () => {
    expect(await gate({ [QUERY]: "x", "Notes/A.md": "x", "Notes/B.md": "x #private", "Private/C.md": "x" })).toEqual([passages[0]]); expect(await gate({ [QUERY]: "x", "Notes/A.md": "x" })).toEqual([passages[0]]);
  });
  it("is nothing when the question is private or gone, or when the capture does not say where its notes are", async () => {
    await expect(gate({ [QUERY]: "#private", "Notes/A.md": "x" })).rejects.toThrow("is private"); await expect(gate({ "Notes/A.md": "x" })).rejects.toThrow("gone"); await expect(gate({ [QUERY]: "x", "Notes/A.md": "x" }, { queryPath: QUERY })).rejects.toThrow("Make a new capture");
  });
});
