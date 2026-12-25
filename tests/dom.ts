/** Obsidian's additions to the DOM, enough for the plugin's own views. Use with the jsdom environment. */
interface Options { text?: string; cls?: string; href?: string; attr?: Record<string, string> }
export function installObsidianDom(): void {
  const make = (tag: string, options: Options = {}) => {
    const el = document.createElement(tag);
    if (options.text) el.textContent = options.text;
    if (options.cls) el.className = options.cls;
    if (options.href) el.setAttribute("href", options.href);
    for (const [name, value] of Object.entries(options.attr ?? {})) el.setAttribute(name, value);
    return el;
  };
  Object.assign(globalThis, { createFragment: () => document.createDocumentFragment(), createEl: make, createDiv: (options?: Options) => make("div", options) });
  Object.assign(HTMLElement.prototype, {
    createEl(this: HTMLElement, tag: string, options?: Options) { return this.appendChild(make(tag, options)); },
    createDiv(this: HTMLElement, options?: Options) { return this.appendChild(make("div", options)); },
    createSpan(this: HTMLElement, options?: Options) { return this.appendChild(make("span", options)); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    setText(this: HTMLElement, text: string) { this.textContent = text; },
    addClass(this: HTMLElement, ...names: string[]) { this.classList.add(...names); },
    removeClass(this: HTMLElement, ...names: string[]) { this.classList.remove(...names); },
    toggleClass(this: HTMLElement, name: string, on: boolean) { this.classList.toggle(name, on); },
    scrollIntoView() {},
  });
}
