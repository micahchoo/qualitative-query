/** The name of a passage while the vault stays as it is. The search worker reads the note from it, so both sides use this. */
export const blockId = (path: string, firstLine: number, lastLine: number): string => `${path}:${firstLine}-${lastLine}`;
export const noteOf = (id: string): string => id.slice(0, id.lastIndexOf(":"));
