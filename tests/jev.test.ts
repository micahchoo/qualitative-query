import { expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ status: 200, text: "", fault: "" }));
const asked = vi.hoisted(() => [] as Array<{ url: string; headers: Record<string, string>; body: string }>);
vi.mock("obsidian", async original => ({ ...await original<object>(), requestUrl: async (request: never) => { asked.push(request); const { status, text, fault } = answer; if (fault) throw new Error(fault); return { status, get json() { return JSON.parse(text); } }; } }));
import { JevBusy, JevClient, requestSizes } from "../src/jev";
import type { Offer, QueryCriteria } from "../src/types";

const offer = (texts: string[], criteria: QueryCriteria = { mode: "generic" }, context = "shared context", batchSize = 10): Offer =>
  ({ question: "k", asked: { question: "What “defines” conflict?", criteria, contextPaths: [] }, context, model: "jev-1.13.0", batchSize, passages: texts.map((text, i) => ({ key: `k${i}`, path: "a.md", text })) });
const ask = (given: Offer, reply: { status?: number; text?: string; fault?: string }) => { asked.length = 0; Object.assign(answer, { status: 200, text: "", fault: "" }, reply); return new JevClient("secret", given.model, given.batchSize).ask(given, given.passages); };
const reply = (answers: object) => ({ text: JSON.stringify({ answers, usage: { input_tokens: 900 } }) });
const body = () => JSON.parse(asked[0].body);

it("keeps the body of one passage as it was, so that earlier scores stay good", async () => {
  const { scores, inputTokens } = await ask(offer(["one passage"]), reply({ relevant: { noul: .6 } }));
  expect(scores.get("k0")).toEqual({ score: .6, contribution: "other", scores: { relevant: .6 } }); expect(inputTokens).toBe(900);
  expect(body().state).toEqual({ question: "What “defines” conflict?", candidate_passage: "one passage", context_notes: "shared context" });
  expect(body().questions.relevant.instructions).toBe("Does this passage answer the question: “What “defines” conflict?”?");
});
it("asks the default questions, and takes the best score and the contribution", async () => {
  const { scores } = await ask(offer(["one"], { mode: "default" }), reply({ definition: { noul: .2 }, condition: { noul: .9 }, distinction: { noul: .1 }, contribution: { choice: "condition" } }));
  expect(scores.get("k0")).toMatchObject({ score: .9, contribution: "condition" }); expect(body().questions.contribution.type).toBe("choice");
});
it("carries several passages in one request, with the shared part once, and splits the answers", async () => {
  const { scores, invalid } = await ask(offer(["first", "second"]), reply({ "p100.relevant": { noul: .8 }, "p101.relevant": { noul: .1 }, stray: { noul: .5 } }));
  expect([scores.get("k0")!.score, scores.get("k1")!.score, invalid]).toEqual([.8, .1, undefined]);
  expect(body().state).toEqual({ question: "What “defines” conflict?", context_notes: "shared context", passages: { p100: "first", p101: "second" } }); expect(body().questions["p100.relevant"].instructions.inspect).toBe("passages.p100");
});
it("keeps the good answers that come with a bad one", async () => {
  const { scores, invalid } = await ask(offer(["first", "second"]), reply({ "p100.relevant": { noul: .8 }, "p101.relevant": { noul: 7 } }));
  expect([...scores.keys()]).toEqual(["k0"]); expect(invalid!.message).toContain("invalid score");
});
it.each([[1, 10], [9, 10], [10, 10], [11, 10], [25, 10], [3, 1]])("counts the characters of %i passages, %i to a request, exactly", async (count, size) => {
  const all = offer(Array.from({ length: count }, (_, i) => `Pas"sage\n${i} é`.repeat(i + 1)), { mode: "default" }, "Con\ttext", size); let characters = 0, requests = 0;
  for (let at = 0; at < count; at += size) { const passages = all.passages.slice(at, at + size); asked.length = 0; await new JevClient("k", all.model, size).ask(all, passages).catch(() => {}); characters += asked[0].body.length; requests++; }
  expect(requestSizes(all, count)).toEqual({ requests, total: characters });
});
it.each([["Too Many Requests", 429, /too many requests \(429\)/, true], ["", 429, /too many requests \(429\)/, true], ["<html>busy", 529, /overloaded \(529\)/, true], ["no", 401, /authentication failed \(401\)/, false], ["", 422, /rejected the request \(422\)/, false], ["ECONNREFUSED", 502, /failed \(502\)/, false], ["", 408, /failed \(408\)/, false], ["<html>", 200, /not a readable answer/, false]] as const)("reads the status before the body: “%s” with %i", async (text, status, message, busy) => {
  const fault = await ask(offer(["x"]), { status, text }).then(() => undefined, (error: Error) => error);
  expect(fault!.message).toMatch(message); expect(fault instanceof JevBusy).toBe(busy); expect(asked).toHaveLength(1);
});
it("says after a broken connection that the text may have arrived", async () => {
  await expect(ask(offer(["x"]), { fault: "net::ERR_CONNECTION_RESET" })).rejects.toThrow("may have arrived");
});
it("sends the key only to Jev, and on a connection of its own", async () => {
  await ask(offer(["x"]), reply({ relevant: { noul: 1 } }));
  expect(asked[0]).toMatchObject({ url: "https://api.typesafe.ai/v1/systemone", headers: { Authorization: "Bearer secret", Connection: "close" } });
  asked.length = 0; await expect(new JevClient(" ", "jev-1.13.0").ask(offer(["x"]), offer(["x"]).passages)).rejects.toThrow("key"); expect(asked).toEqual([]);
});
