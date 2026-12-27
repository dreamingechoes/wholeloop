// Builds the document one element at a time. Everything that wl recorded becomes text here, and the
// policy of the page refuses any code that would read it as HTML.
export type Child = Node | string | number | false | null | undefined | readonly Child[]
type Attributes = Record<string, string | number | boolean | null | undefined>

function fill(element: Element, attributes: Attributes, children: readonly Child[]) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue
    element.setAttribute(name, value === true ? '' : `${value}`)
  }
  const add = (child: Child): void => {
    if (child === false || child === null || child === undefined) return
    if (Array.isArray(child)) for (const each of child) add(each)
    else element.append(child instanceof Node ? child : `${child}`)
  }
  add(children)
}

/** An element of the page. What it holds is always text. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  fill(element, attributes, children)
  return element
}

/** An element of a drawing, which needs a namespace of its own. What it holds is always text. */
export function svg(tag: string, attributes: Attributes = {}, ...children: Child[]): SVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  fill(element, attributes, children)
  return element
}

/** The policy refuses a style attribute, and allows a style that the script of the page sets. */
export function wide(element: HTMLElement, percent: number): HTMLElement {
  element.style.width = `${Math.max(0, Math.min(100, percent))}%`
  return element
}

/** The first element that matches, or null. */
export const one = <T extends Element>(selector: string) => document.querySelector<T>(selector)

/** A sentence of a spec or a model, with what it wrote between backticks as code. */
export const prose = (text: string): Child[] =>
  text.split(/`([^`\n]+)`/).map((part, index) => (index % 2 ? h('code', {}, part) : part))

/** A command with the button that copies it. The button does what it says and nothing else. */
export const command = (text: string) =>
  h('div', { class: 'cmd' }, h('code', {}, text), h('button', { 'data-copy': text }, 'Copy'))
