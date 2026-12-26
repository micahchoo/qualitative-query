// @vitest-environment jsdom
import { expect, it } from "vitest";
import { TypingPause } from "../src/typing-pause";

const after = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const waits = (pause: TypingPause, path = "Q.md") => { const state = { over: false }; void pause.rest(path).then(() => { state.over = true; }); return state; };
it("waits until no letter came for a moment, so that no word is cut in two", async () => {
  const pause = new TypingPause(() => true), wait = waits(pause), other = waits(pause, "Other.md");
  for (let i = 0; i < 4; i++) { await after(110); pause.typed("Q.md"); }
  expect(wait.over).toBe(false); expect(other.over).toBe(true); await after(400); expect(wait.over).toBe(true);
});
it("does not wait for a note that stands in no editor, nor when Obsidian ends", async () => {
  const closed = waits(new TypingPause(() => false)); await after(0); expect(closed.over).toBe(true);
  const pause = new TypingPause(() => true), wait = waits(pause); await after(20); expect(wait.over).toBe(false);
  pause.end(); await after(0); expect(wait.over).toBe(true);
  const later = waits(pause); await after(0); expect(later.over).toBe(true);
});
it("does not hold a write back that protects something when nobody types, and only briefly when somebody does", async () => {
  const pause = new TypingPause(() => true), state = { quiet: false, busy: false }; void pause.restBriefly("Q.md").then(() => { state.quiet = true; }); await after(0); expect(state.quiet).toBe(true);
  pause.typed("Q.md"); void pause.restBriefly("Q.md").then(() => { state.busy = true; }); await after(100); expect(state.busy).toBe(false); await after(280); expect(state.busy).toBe(true);
});
