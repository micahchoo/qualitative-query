import type { MakeButton } from "./send-request";
import type { Scoped } from "./types";

/** Where a question looks, for the reader. */
export interface Place {
  /** The scope that the note asks for, in words. */
  words: string;
  /** The reader widened the question here. The note was not changed. */
  wide: boolean;
  /** It cannot be widened here: the lines themselves are in fields beside it. */
  fixed?: true;
  /** Why it cannot be widened or narrowed now. */
  busy?: string;
}

const NAMED = 50;
const notes = (count: number): string => `${count.toLocaleString()} note${count === 1 ? "" : "s"}`;

const AGAIN_MS = 500;

/** What the lines `folder:`, `tag:` and `period:` let in, above the offer that they limit, and the way out of them. */
export class ScopeLine {
  private readonly el: HTMLElement;
  private readonly row: HTMLElement;
  private readonly what: HTMLElement;
  private readonly count: HTMLElement;
  private readonly remarks: HTMLElement;
  private readonly unclear: LeftOut;
  private readonly undated: LeftOut;
  private readonly button: HTMLElement;
  private readonly busy: HTMLElement;
  private wide = false;
  private pressedAt = -Infinity;

  constructor(parent: HTMLElement, button: MakeButton, look: (wide: boolean) => void) {
    this.el = parent.createDiv({ cls: "qq-scope" });
    this.what = this.el.createEl("p");
    this.remarks = this.el.createEl("ul", { cls: "qq-warning" });
    this.count = this.el.createEl("p", { cls: "qq-status" });
    const row = this.row = this.el.createDiv({ cls: "qq-send-actions qq-scope-actions" });
    // Below the button, so that opening one does not move the button.
    this.unclear = new LeftOut(this.el, "A property “date” decides, also when it cannot be read. Write it as year, month, day, such as 2025-03-14. In 03/04/2025, nobody can tell the day from the month.");
    this.undated = new LeftOut(this.el, "To give a note a date, write one in its properties, such as date: 2025-03-14. The time of the file is not used, because a sync or a copy changes it.");
    this.button = button(row, "scope", "", () => {
      if (this.button.getAttribute("aria-disabled") === "true") return;
      // The second press of a double click would turn it back, and nothing would seem to happen.
      const now = performance.now(), again = now - this.pressedAt < AGAIN_MS;
      this.pressedAt = now;
      if (!again) look(!this.wide);
    });
    this.busy = row.createSpan({ cls: "qq-status" });
    this.el.hidden = true;
  }

  show(place: Place | undefined, scope: Scoped | undefined): void {
    this.el.hidden = !place;
    if (!place) return;
    this.wide = place.wide;
    this.row.hidden = place.fixed === true;
    const where = place.words ? `notes ${place.words}` : "the notes that its lines name";
    this.what.setText(place.wide ? `Looks in the whole vault for now. The question itself still says: only ${where}.` : `Looks only in ${where}.`);
    this.button.setText(place.wide ? "Use the narrow question again" : "Search the whole vault");
    this.button.setAttribute("aria-disabled", String(place.busy !== undefined));
    this.busy.setText(place.busy ?? "");
    this.remarks.empty();
    for (const remark of scope?.remarks ?? []) this.remarks.createEl("li", { text: remark });
    this.remarks.hidden = !scope?.remarks.length;
    this.count.setText(scope ? [
      `${scope.notes.size.toLocaleString()} of ${notes(scope.of)}, ${scope.passages.toLocaleString()} of ${scope.ofPassages.toLocaleString()} passages.`,
      scope.dates && scope.notes.size && `Dates come from ${[scope.dates.name && `the name of the note (${scope.dates.name.toLocaleString()})`, scope.dates.date && `a property “date” (${scope.dates.date.toLocaleString()})`, scope.dates.created && `a property “created” (${scope.dates.created.toLocaleString()})`].filter(Boolean).join(", ")}.`,
      scope.unread && `Obsidian has not read ${notes(scope.unread)} yet, so ${scope.unread === 1 ? "it is" : "they are"} left out until then.`,
    ].filter(Boolean).join(" ") : "The scores of Jev stay. A passage that it judged is shown here only if it is also among the best local matches of the whole vault.");
    const unclear = scope?.unclear ?? [], undated = scope?.undated ?? [];
    this.unclear.show(`${notes(unclear.length)} left out: ${unclear.length === 1 ? "its date" : "their dates"} cannot be read`, unclear.map(({ path, says }) => `${path} (${says})`));
    this.undated.show(`${notes(undated.length)} left out: no date found`, undated);
  }
}

/** Notes that a period leaves out, folded, with the way to bring them in. */
class LeftOut {
  private readonly el: HTMLDetailsElement;
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;

  constructor(parent: HTMLElement, help: string) {
    this.el = parent.createEl("details");
    this.count = this.el.createEl("summary");
    this.el.createEl("p", { cls: "qq-status", text: help });
    this.list = this.el.createEl("ul");
  }

  show(count: string, names: string[]): void {
    this.el.hidden = !names.length;
    this.count.setText(count);
    this.list.empty();
    for (const name of names.slice(0, NAMED)) this.list.createEl("li", { text: name });
    if (names.length > NAMED) this.list.createEl("li", { text: `and ${notes(names.length - NAMED)} more` });
  }
}
