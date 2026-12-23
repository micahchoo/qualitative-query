export async function requestUrl(): Promise<never> { throw new Error("requestUrl is unavailable in unit tests"); }
export function parseYaml(value: string): Record<string, unknown> { return Object.fromEntries(value.split("\n").flatMap((line) => { const match = line.match(/^([\w-]+):\s*(.*)$/); return match ? [[match[1], match[2]]] : []; })); }
export class Modal {}
export class Notice { static shown: string[] = []; constructor(text: string) { Notice.shown.push(text); } }
export class Setting {}
export class PluginSettingTab {}
export class TFile { constructor(public path: string) {} }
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
