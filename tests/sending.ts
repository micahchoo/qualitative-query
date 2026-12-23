import "fake-indexeddb/auto";
import { JevClient } from "../src/jev";
import { ScoreCache } from "../src/score-cache";
import { FENCE, open as openQuestion, settle } from "./open-question";
import { net, transport } from "./wire";

export const jev = (batch = 3, model = "jev-1.13.0") => new JevClient("lab", model, batch, transport);
export const store = () => new ScoreCache({ read: async () => null }, { databaseName: `scores-${net.database}` });
export const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet"];
export const vault = { "Notes/A.md": names.slice(0, 6).map((name, i) => `${name} solitude .${95 - i}`).join("\n\n"), "Notes/B.md": names.slice(6).map((name, i) => `${name} solitude .${89 - i}`).join("\n\n") };
export const long = async () => { for (let i = 0; i < 6; i++) { await settle(); await new Promise(resolve => setTimeout(resolve, 5)); } };

/** One open question that Jev has judged nothing of. */
export function open(notes: Record<string, string> = vault, { fence = `${FENCE}\nlimit: 20`, cache = store(), client = jev() } = {}) {
  const v = openQuestion(notes, { client, cache, fence });
  const send = () => v.el.querySelector<HTMLDetailsElement>(".qq-send:not([hidden])");
  const input = () => v.el.querySelector<HTMLInputElement>(".qq-send input")!;
  const judged = () => v.rows().filter(row => /Jev score/.test(row.textContent!)).length;
  return { ...v, cache, send, input, judged, says: () => send()?.textContent ?? "", ended: () => v.el.querySelector(".qq-send-note:not([hidden])")?.textContent ?? "", progress: () => v.el.querySelector(".qq-progress:not([hidden])")?.textContent ?? "",
    type: (value: string) => { input().value = value; input().dispatchEvent(new Event("input")); },
    act: (action: string) => v.el.querySelector<HTMLElement>(`[data-qq-action="${action}"]`)!.click() };
}
/** Jev answers when the test says so. */
export const held = () => { const waiting: Array<(status: number) => void> = []; net.answer = () => new Promise(resolve => waiting.push(resolve)); return { waiting, answer: async (status = 200) => { waiting.splice(0).forEach(done => done(status)); await settle(); } }; };
