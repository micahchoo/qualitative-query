// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Component, MarkdownRenderer, type App } from "obsidian";
import { applyChoices } from "../src/manual-selection";
import { parseMarkdown } from "../src/markdown";
import { inertQueryBlocks, ResultPanel, type PanelActions } from "../src/render";
import { visibleSelection } from "../src/selection";
import type { QueryResult, QuerySpec } from "../src/types";
import { installObsidianDom } from "./dom";

installObsidianDom();
const spec: QuerySpec = { question: "test", folder: "Questions", contextPaths: [], criteria: { mode: "generic" } };
const blocks = parseMarkdown("source.md", "First passage.\n\nSecond passage.");
const result: QueryResult = { status: "ready", candidates: [], judgements: blocks.map(candidate => ({ candidate: { ...candidate, lexicalScore: 1 }, score: 1, contribution: "other", scores: {} })) };
const content = async (value: QueryResult) => {
  const review = await applyChoices({ included: [], removed: [], order: [] }, value, () => blocks);
  return { spec, review, shown: visibleSelection(review.result.judgements, 0), settled: true, unreadable: [], sending: { underWay: 0 } };
};
const panel = () => {
  const owner = new Component(), container = document.body.appendChild(document.createElement("div"));
  return { container, panel: owner.addChild(new ResultPanel({} as App, container, candidate => candidate, {} as PanelActions)), owner };
};
const button = (el: Element, text: string) => Array.from(el.querySelectorAll("button")).find(value => value.textContent === text)!;
const render = vi.spyOn(MarkdownRenderer, "render");
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { render.mockReset(); });

it("stops rendering further passages when closed during a Markdown render", async () => {
  let finish!: () => void;
  render.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const { panel: view, owner, container } = panel();
  const showing = view.show(await content(result));
  owner.unload(); finish();
  expect(await showing).toBe(false);
  expect(render).toHaveBeenCalledTimes(1);
  expect(container.childElementCount).toBe(0);
});
it("ignores an older expansion failure after a newer render succeeds", async () => {
  let rejectOlder!: (error: Error) => void;
  render.mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectOlder = reject; }))
    .mockImplementationOnce(async (_app, _text, el) => { el.textContent = "newer"; });
  const { panel: view, container } = panel();
  await view.show(await content({ ...result, judgements: result.judgements.slice(0, 1) }));
  button(container, "Show nearby text").click(); button(container, "Hide nearby text").click();
  await Promise.resolve();
  rejectOlder(new Error("late failure")); await new Promise(resolve => setTimeout(resolve));
  expect(container.querySelector(".qq-source-content")!.textContent).toBe("newer");
});
it("draws a passage once, however often its results refresh", async () => {
  render.mockResolvedValue(undefined);
  const { panel: view, container } = panel();
  await view.show(await content(result));
  const first = container.querySelector(".qq-result");
  await view.show(await content({ ...result, judgements: [...result.judgements].reverse() }));
  expect(render).toHaveBeenCalledTimes(2);
  expect(container.querySelectorAll(".qq-result")[1]).toBe(first);
});
it("does not run a question quoted inside a passage", () => {
  expect(inertQueryBlocks("```qq\nWhat?\n```")).toBe("```text\nWhat?\n```");
});
