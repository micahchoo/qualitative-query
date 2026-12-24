/**
 * The date of a note. A property `date` that a person wrote decides: when it cannot be read, no other date takes
 * its place, because the note would then stand in a period that its own date denies. Times of files are not used: a
 * sync or a copy changes them.
 */
export type DateFrom = "date" | "name" | "created";
export type NoteDate = { day: string; from: DateFrom } | { /** The property as it stands there. It cannot be read. */ unclear: string };

const YEAR_FIRST = /(?:^|\D)(\d{4})([-._/])(\d{1,2})\2(\d{1,2})(?!\d)/g;
const YEAR_LAST = /(?:^|\D)(\d{1,2})([-./])(\d{1,2})\2(\d{4})(?!\d)/;
/** Without marks between them, eight digits are often no date, so only near years count. A time can follow. */
const DIGITS = /(?:^|\D)((?:19|20)\d{2})(\d{2})(\d{2})(?:\d{4}|\d{6})?(?!\d)/g;
/** In a name, `2024.1.2` is more often a version. */
const IN_NAME = /(?:^|\D)([1-9]\d{3})([-._])(\d{2})\2(\d{2})(?!\d)/g;

export function exists(year: number, month: number, day: number): boolean {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
const dayOn = (year: string, month: string, day: string): string | undefined => exists(+year, +month, +day) ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : undefined;
/** The day that is written first. */
function firstDay(text: string, marked: RegExp): string | undefined {
  const found = [...[...text.matchAll(marked)].map(({ index, 1: year, 3: month, 4: day }) => ({ index, day: dayOn(year, month, day) })), ...[...text.matchAll(DIGITS)].map(({ index, 1: year, 2: month, 3: day }) => ({ index, day: dayOn(year, month, day) }))];
  return found.filter(({ day }) => day).sort((a, b) => a.index - b.index)[0]?.day;
}

/** The day that a property names. `03/04/2025` can be read in two ways, so it names none. */
function dayIn(text: string): string | undefined {
  const day = firstDay(text, YEAR_FIRST), last = YEAR_LAST.exec(text);
  if (day || !last) return day;
  const readings = new Set([dayOn(last[4], last[3], last[1]), dayOn(last[4], last[1], last[3])].filter(Boolean));
  return readings.size === 1 ? [...readings][0] : undefined;
}

const SHOWN = 60;
function shown(value: unknown): string {
  const text = (typeof value === "string" ? value : JSON.stringify(value)).replace(/\s+/g, " ").trim();
  return text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text;
}
/** What a property says first. A list without values, or an empty text, says nothing. */
const said = (value: unknown): unknown => [value].flat(Infinity).find(one => one !== null && one !== undefined && (typeof one !== "string" || one.trim()));

const CREATED = new Set(["created", "created at", "date created", "creation date"]);
export function dayOf(path: string, properties: Record<string, unknown> = {}): NoteDate | undefined {
  const written = Object.entries(properties).flatMap(([name, value]) => { const first = said(value); return first === undefined ? [] : [{ name, key: name.toLowerCase().replace(/[\s_-]+/g, " ").trim(), value: first }]; });
  const read = ({ value }: { value: unknown }) => typeof value === "string" || typeof value === "number" ? dayIn(String(value)) : undefined;
  const unclear = ({ name, value }: { name: string; value: unknown }) => ({ unclear: `${name.trim()}: ${shown(value)}` });
  const date = written.find(({ key }) => key === "date");
  if (date) { const day = read(date); return day ? { day, from: "date" } : unclear(date); }
  const named = firstDay(path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, ""), IN_NAME);
  if (named) return { day: named, from: "name" };
  const created = written.filter(({ key }) => CREATED.has(key)), day = created.map(read).find(Boolean);
  return day ? { day, from: "created" } : created[0] && unclear(created[0]);
}
