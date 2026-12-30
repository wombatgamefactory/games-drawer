// Tiny helpers for building elements. No framework.

type Child = Node | string | null | undefined | false;
type Props = {
  class?: string;
  /** Trusted markup only: our own SVG, never text from a player or a file. */
  html?: string;
  text?: string;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (event: HTMLElementEventMap[K]) => void }>;
  style?: Record<string, string>;
} & Record<string, unknown>;

/** `el('button', { class: 'btn', on: { click } }, 'Deal')`. Unknown props become attributes. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') element.className = String(value);
    else if (name === 'html') element.innerHTML = String(value);
    else if (name === 'text') element.textContent = String(value);
    else if (name === 'on') {
      for (const [type, handler] of Object.entries(value as Record<string, EventListener>)) element.addEventListener(type, handler);
    } else if (name === 'style') {
      for (const [property, setting] of Object.entries(value as Record<string, string>)) element.style.setProperty(property, setting);
    } else element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child) element.append(child);
  }
  return element;
}

/** An element from trusted markup. */
export function fromHtml(markup: string): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  return holder.firstElementChild as HTMLElement;
}

export const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
