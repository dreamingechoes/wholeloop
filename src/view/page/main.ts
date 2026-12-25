// Starts the page: reads its data, draws the view that the person looks at, and answers to them.
import { h, one } from './dom.js'
import {
  clock,
  FILTERS,
  type Filter,
  type Looking,
  needsYou,
  oldNote,
  type PageData,
  shown,
} from './model.js'
import { factoryView, resultsView, workView } from './views.js'

const data: PageData = JSON.parse(one('#data')?.textContent ?? '{}')
const root = document.documentElement
const VIEWS = ['work', 'results', 'factory'] as const
type View = (typeof VIEWS)[number]

/** Kept by the browser when it can. A page that is a file may have no place to keep anything. */
const kept = (name: string): string | null => {
  try {
    return localStorage.getItem(`wl-${name}`)
  } catch {
    return null
  }
}
const keep = (name: string, value: string) => {
  try {
    localStorage.setItem(`wl-${name}`, value)
  } catch {
    // It starts from the beginning the next time.
  }
}

const known = (run: string | undefined) => data.work.some((item) => item.run === run)
const started = known(data.start) ? (data.start ?? '') : ''
const filter = FILTERS.find(({ key }) => key === kept('filter'))?.key ?? ''
const looking: Looking = {
  project: '',
  // A page that starts at one piece of work has to show it.
  filter: started ? '' : filter,
  search: '',
}
let view: View = 'work'
let chosen = started
/** On a narrow screen, whether the item covers the list. */
let open = Boolean(started)

function draw(focus?: string) {
  const items = shown(data.work, looking)
  if (!items.some(({ run }) => run === chosen)) chosen = items[0]?.run ?? ''
  const at = one('.list')?.scrollTop ?? 0
  one('#main')?.replaceChildren(
    view === 'work'
      ? workView(data, looking, { chosen, open })
      : view === 'results'
        ? resultsView(data, looking)
        : factoryView(data, looking),
  )
  const list = one('.list')
  if (list) list.scrollTop = at
  for (const button of document.querySelectorAll<HTMLElement>('nav button'))
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  const all = { name: '', needs: data.needs, missing: undefined }
  one('#projects')?.replaceChildren(
    ...[all, ...data.projects].map(({ name, needs, missing }) =>
      h(
        'button',
        {
          'data-project': name,
          'aria-pressed': name === looking.project ? 'true' : 'false',
          title: missing ? 'Its folder is not there' : undefined,
        },
        h('span', { class: missing ? 'muted' : '' }, name || 'All projects'),
        needs > 0 && h('span', { class: 'count', 'aria-label': `${needs} need you` }, needs),
      ),
    ),
  )
  if (focus) one<HTMLElement>(focus)?.focus({ preventScroll: true })
}

const remember = () =>
  history.replaceState(null, '', `#${view === 'work' ? encodeURIComponent(chosen) : view}`)

function follow() {
  const place = decodeURIComponent(location.hash.slice(1))
  const named = VIEWS.find((name) => name === place)
  if (named) view = named
  else if (known(place)) {
    view = 'work'
    choose(place)
  }
}

/** Shows an item, and leaves out only what hides it. */
function choose(run: string) {
  const item = data.work.find((item) => item.run === run)
  if (!item) return
  view = 'work'
  chosen = run
  open = true
  if (looking.project !== item.project) looking.project = ''
  const hidden = () => !shown(data.work, looking).includes(item)
  if (hidden()) looking.filter = ''
  if (hidden()) search('')
}

function search(words: string) {
  looking.search = words
  const field = one<HTMLInputElement>('#search')
  if (field && field.value !== words) field.value = words
}

const quoted = (value: string) => `"${CSS.escape(value)}"`

async function copy(button: HTMLElement, text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Some browsers have no clipboard for a file, and copy what is selected.
    const range = document.createRange()
    range.selectNodeContents(button.previousElementSibling ?? button)
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
    document.execCommand('copy')
  }
  button.textContent = 'Copied'
  setTimeout(() => {
    button.textContent = 'Copy'
  }, 1400)
}

function dress(theme: string) {
  root.dataset.theme = theme
  const button = one('#theme')
  if (button) button.textContent = theme === 'dark' ? 'Light' : 'Dark'
}

document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('button')
  if (!button) return
  const own = button.dataset
  if (own.copy !== undefined) {
    void copy(button, own.copy)
    return
  }
  if (button.id === 'theme') {
    dress(root.dataset.theme === 'dark' ? 'light' : 'dark')
    keep('theme', root.dataset.theme ?? 'light')
    return
  }
  let focus = ''
  if (own.view) {
    view = VIEWS.find((name) => name === own.view) ?? 'work'
    open = false
    focus = `[data-view=${view}]`
  } else if (own.project !== undefined) {
    looking.project = own.project
    open = false
    focus = `[data-project=${quoted(own.project)}]`
  } else if (own.filter !== undefined || own.all !== undefined) {
    looking.filter = (own.filter ?? '') as Filter
    if (own.all !== undefined) search('')
    keep('filter', looking.filter)
    open = false
    focus = `.filter [data-filter="${looking.filter}"]`
  } else if (own.back !== undefined) {
    open = false
    focus = `.item[data-item=${quoted(chosen)}]`
  } else if (own.item) {
    choose(own.item)
    focus = open && innerWidth <= 820 ? '.back' : `.item[data-item=${quoted(own.item)}]`
  } else return
  draw(focus)
  remember()
  if (own.item) one('.detail')?.scrollTo(0, 0)
})

one<HTMLInputElement>('#search')?.addEventListener('input', (event) => {
  looking.search = (event.target as HTMLInputElement).value
  view = 'work'
  open = false
  draw()
})

document.addEventListener('keydown', (event) => {
  const from = event.target as HTMLElement
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !from.matches('.item')) return
  event.preventDefault()
  const items = [...document.querySelectorAll<HTMLElement>('.item')]
  const next = items[items.indexOf(from) + (event.key === 'ArrowDown' ? 1 : -1)]
  if (!next?.dataset.item) return
  chosen = next.dataset.item
  draw(`.item[data-item=${quoted(chosen)}]`)
  remember()
  document.activeElement?.scrollIntoView({ block: 'nearest' })
})

addEventListener('hashchange', () => {
  follow()
  draw()
})

function age() {
  const note = oldNote(data.readAt, Date.now())
  const place = one<HTMLElement>('#old')
  if (!place || !note) return
  place.hidden = false
  place.replaceChildren(
    h('span', {}, `${note} Write it again with `),
    h('code', {}, 'wl view'),
    '.',
  )
}

const written = one('#readat')
if (written) written.textContent = `Read at ${clock(data.readAt)}`
dress(kept('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
document.title = `wholeloop: ${data.work.filter(needsYou).length || 'nothing'} waiting for you`
age()
setInterval(age, 60_000)
follow()
draw()
