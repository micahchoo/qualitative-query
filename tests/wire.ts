import type { JevTransport } from "../src/jev";

/** What reached the wire: every request, and every passage of it, repeats included. */
export const net = { bodies: [] as any[], wire: [] as string[], answer: (() => 200) as (texts: string[]) => Promise<number> | number, database: 0 };
export const clearNet = () => { net.bodies = []; net.wire = []; net.answer = () => 200; net.database++; };
export const passagesOf = (body: any): string[] => body.state.passages ? Object.values(body.state.passages) : [body.state.candidate_passage];
/** The score this stand-in for Jev gives a passage: the number in its text. */
export const resultScore = (text: string): number => Number(/0?\.\d+/.exec(text)?.[0] ?? 0);
export const transport: JevTransport = { post: async (_url, _headers, body: any) => {
  const texts = passagesOf(body); net.bodies.push(body); net.wire.push(...texts);
  const status = await net.answer(texts), score = (text: string) => ({ noul: resultScore(text) });
  return { status, json: { answers: body.state.passages ? Object.fromEntries(Object.entries<string>(body.state.passages).map(([id, text]) => [`${id}.relevant`, score(text)])) : { relevant: score(texts[0]) }, usage: { input_tokens: 100 * texts.length } } };
} };
