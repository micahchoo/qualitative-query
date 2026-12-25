// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Checks } from "../src/check";
import { FENCE, open as openQuestion } from "./open-question";
import { held, jev, vault } from "./sending";
import { allGoes } from "./helpers";
import { clearNet, net } from "./wire";

// A file of its own: local search shares one timer, and it must not wait for a clock that a test took away.
beforeEach(() => { document.body.replaceChildren(); clearNet(); });

describe("an answer that is late", () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] }); });
  const pass = async (ms: number) => { for (let part = 0; part < 10; part++) { await vi.advanceTimersByTimeAsync(ms / 10); for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); } };
  const start = async () => { const v = openQuestion(vault, { client: jev(), cache: { get: async () => undefined, set: async () => {} } as never, fence: `${FENCE}\nlimit: 20` }); while (!v.el.querySelector(".qq-send:not([hidden])")) await pass(200); await pass(1000); const jevs = held(); v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!.click(); await pass(100); expect(net.wire).toHaveLength(10); return { v, jevs, text: () => v.el.textContent! }; };
  it("ends the check after 60 seconds, is not offered, and is used when it comes", async () => {
    const { v, jevs, text } = await start(); await pass(61_000);
    expect(v.button("Stop")).toBeUndefined(); expect(text()).toContain("Jev has 10 passages and has not answered yet."); expect(v.el.querySelector(".qq-send:not([hidden])")).toBeNull();
    jevs.waiting.splice(0).forEach(done => done(200)); await pass(1000); expect(text().match(/Jev score/g)).toHaveLength(10); expect(net.wire).toHaveLength(10);
  });
  it.each([500, 429])("becomes “not judged” when it is a late %i, and nothing goes again", async status => {
    const { v, jevs, text } = await start(); await pass(61_000); jevs.waiting.splice(0).forEach(done => done(status)); await pass(300_000); void v.refresh(); await pass(120_000);
    expect(net.wire).toHaveLength(10); expect(text()).toContain("10 passages not judged by Jev");
  });
  it("keeps six requests at most at the network, also when none is answered", async () => {
    const v = openQuestion(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`Notes/N${i}.md`, `Word${i} solitude .8`])), { client: jev(), cache: { get: async () => undefined, set: async () => {} } as never });
    const button = () => v.el.querySelector<HTMLElement>('.qq-send:not([hidden]) [data-qq-action="send"]'), jevs = held();
    while (!button()) await pass(200); await pass(1000); button()!.click(); await pass(61_000); expect(net.bodies).toHaveLength(6); expect(v.el.textContent).toContain("Jev did not answer in 60 seconds.");
    button()!.click(); await pass(61_000); expect(net.bodies).toHaveLength(6); expect(v.el.textContent).toContain("quit Obsidian and open it again");
    jevs.waiting.splice(0).forEach(done => done(200)); await pass(1000); expect(net.bodies).toHaveLength(6); button()!.click(); await pass(1000); expect(net.bodies).toHaveLength(12);
    v.view.unload(); jevs.waiting.splice(0).forEach(done => done(200)); await pass(2000);
  });
  /** Checks without a view. Their pause before a second try is the real one. */
  const bare = (questions: Record<string, number>) => {
    const checks = new Checks({ ...allGoes, asked: async () => Object.keys(questions).map(question => ({ question, asker: "Q.md" })), context: async () => "", save: async () => {}, note: async path => [`${path} solitude .8`] }, () => {});
    checks.use(jev(1));
    for (const [question, count] of Object.entries(questions)) checks.start({ question, asked: { question, criteria: { mode: "generic" }, contextPaths: [] }, context: "", model: "jev-1.13.0", batchSize: 1,
      passages: Array.from({ length: count }, (_, i) => ({ key: `${question}${i}`, path: `${question}${i}`, text: `${question}${i} solitude .8` })) }, count);
    return checks;
  };
  it("does not go again when the time runs out during the pause before a second try", async () => {
    const jevs = held(), checks = bare({ a: 1 }); await pass(100); expect(net.bodies).toHaveLength(1);
    await pass(59_600); jevs.waiting.splice(0).forEach(done => done(429)); await pass(120_000);
    expect(net.bodies).toHaveLength(1); expect(checks.report("a")).toMatchObject({ over: true, reason: "Jev was busy for too long." });
  });
  it("ends a check of another question that waits for a place that no answer will free", async () => {
    const jevs = held(), checks = bare({ a: 6, b: 1 }); await pass(100); expect(net.bodies).toHaveLength(6); await pass(61_000);
    expect(checks.report("b")).toMatchObject({ over: true, reason: expect.stringContaining("Jev has not answered 6 earlier requests") });
    jevs.waiting.splice(0).forEach(done => done(200)); await pass(1000); expect(net.bodies).toHaveLength(6);
  });
});
