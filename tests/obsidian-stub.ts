export async function requestUrl(): Promise<never> { throw new Error("requestUrl is unavailable in unit tests"); }
export function parseYaml(value: string): Record<string, unknown> { return Object.fromEntries(value.split("\n").flatMap((line) => { const match = line.match(/^([\w-]+):\s*(.*)$/); return match ? [[match[1], match[2]]] : []; })); }
export class Modal { containerEl = document.createElement("div"); contentEl = this.containerEl.appendChild(document.createElement("div")); constructor(public app?: unknown) {} close(): void {} }
export class MarkdownView {}
export class Notice { static shown: string[] = []; constructor(text: string) { Notice.shown.push(text); } }
/** Text fields and buttons, as real elements, so a test can type in them. */
export class Setting {
  readonly el: HTMLElement;
  constructor(parent: HTMLElement) { this.el = parent.appendChild(parent.ownerDocument.createElement("div")); this.el.className = "setting-item"; }
  setName(name: string): this { this.el.dataset.name = name; return this; }
  setDesc(): this { return this; }
  addButton(use: (button: unknown) => void): this {
    const buttonEl = this.el.appendChild(this.el.ownerDocument.createElement("button"));
    const button = { buttonEl, setButtonText: (text: string) => { buttonEl.textContent = text; return button; }, setCta: () => button, setDisabled: () => button, onClick: (then: () => unknown) => { buttonEl.addEventListener("click", () => { void then(); }); return button; } };
    use(button); return this;
  }
  addTextArea(use: (text: unknown) => void): this {
    const inputEl = this.el.appendChild(this.el.ownerDocument.createElement("textarea")), text = { inputEl, setPlaceholder: () => text, onChange: () => text };
    use(text); return this;
  }
  addDropdown(use: (dropdown: unknown) => void): this { use({ selectEl: this.el.appendChild(this.el.ownerDocument.createElement("select")), addOption() {}, onChange() {} }); return this; }
  addText(use: (text: unknown) => void): this {
    const inputEl = this.el.appendChild(this.el.ownerDocument.createElement("input"));
    const text = { inputEl, getValue: () => inputEl.value, setPlaceholder: () => text, setValue: (value: string) => { inputEl.value = value; return text; }, onChange: (then: (value: string) => void) => { inputEl.addEventListener("input", () => then(inputEl.value)); return text; } };
    use(text); return this;
  }
}
export class Plugin { constructor(public app: unknown) {} }
export class PluginSettingTab { containerEl = document.createElement("div"); hide(): void {} }
export class TFile { stat = { mtime: 1 }; constructor(public path: string) {} get extension(): string { return this.path?.split(".").pop() ?? ""; } }
export class TFolder { constructor(public path: string) {} }
/** As Obsidian's: the tags in the text and those in the properties, each with its #. */
export function getAllTags(cache: { tags?: Array<{ tag: string }>; frontmatter?: Record<string, unknown> }): string[] {
  const listed = [cache.frontmatter?.tags, cache.frontmatter?.tag].flat().flatMap(value => typeof value === "string" ? value.split(/[\s,]+/) : []).filter(Boolean);
  return [...cache.tags?.map(({ tag }) => tag) ?? [], ...listed.map(tag => tag.startsWith("#") ? tag : `#${tag}`)];
}
export class Component {
  private children: Component[] = [];
  private cleanups: Array<() => void> = [];
  onload(): void {}
  onunload(): void {}
  load(): void { this.onload(); }
  unload(): void { this.children.splice(0).forEach(child => child.unload()); this.cleanups.splice(0).forEach(fn => fn()); this.onunload(); }
  addChild<T extends Component>(child: T): T { this.children.push(child); child.load(); return child; }
  removeChild<T extends Component>(child: T): T { this.children = this.children.filter(value => value !== child); child.unload(); return child; }
  register(fn: () => void): void { this.cleanups.push(fn); }
  registerDomEvent(el: HTMLElement, type: string, fn: (event: Event) => void): void { el.addEventListener(type, fn); this.register(() => el.removeEventListener(type, fn)); }
}
export class MarkdownRenderChild extends Component { constructor(public containerEl: HTMLElement) { super(); } }
export const MarkdownRenderer = { render: async (_app: unknown, text: string, el: HTMLElement): Promise<void> => { el.textContent = text; } };
export function setIcon(el: HTMLElement, icon: string): void { el.dataset.icon = icon; }
