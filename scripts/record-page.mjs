// Records the page of wl view with invented work (#717): a browser opens it, clicks and takes a picture of
// each moment. The pictures go into one SVG that shows them in turn, so no program for video is needed.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WIDTH = 1100
const HEIGHT = 690
const LAST = 3

/** What a person would do, with what each moment shows and for how many seconds. */
const MOMENTS = [
  { seconds: 4 },
  { click: 'Retry a payment without losing the cart', seconds: 4 },
  { click: 'Results', seconds: 4 },
  { click: 'Factory', seconds: 4 },
  { click: 'Work', seconds: LAST },
]

const BROWSERS = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

/** Starts a browser without a window and with a profile of its own, and gives a way to ask it things. */
async function openBrowser(folder) {
  const program = BROWSERS.find((path) => path && existsSync(path))
  if (!program) throw new Error('No Chrome or Chromium was found. Name it with CHROME=<path>.')
  const profile = join(folder, 'profile')
  const child = spawn(
    program,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--hide-scrollbars',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const ended = new Promise((resolve) => child.on('close', resolve))
  const close = async () => {
    child.kill()
    await ended
  }
  try {
    const file = join(profile, 'DevToolsActivePort')
    for (let turn = 0; !existsSync(file) || !readFileSync(file, 'utf8').includes('\n'); turn++) {
      if (turn > 300) throw new Error('The browser did not start.')
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const [port] = readFileSync(file, 'utf8').split('\n')
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const { webSocketDebuggerUrl } = pages.find(({ type }) => type === 'page')
    const socket = new WebSocket(webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error('The browser does not answer.'))
    })
    const waiting = new Map()
    let last = 0
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data)
      const { resolve, reject } = waiting.get(id) ?? {}
      waiting.delete(id)
      if (error) reject?.(new Error(error.message))
      else resolve?.(result)
    }
    const ask = (method, params = {}) =>
      new Promise((resolve, reject) => {
        waiting.set(++last, { resolve, reject })
        socket.send(JSON.stringify({ id: last, method, params }))
      })
    return { ask, close }
  } catch (error) {
    await close()
    throw error
  }
}

/** The middle of the button, link or row with this text, which is where a person would click. */
const placeOf = (text) => `(() => {
  const all = [...document.querySelectorAll('button, a, h2, h3, strong, [role=button]')]
  const found = all.filter((one) => one.textContent.trim().startsWith(${JSON.stringify(text)}) && one.getClientRects().length)
  const one = found.sort((a, b) => a.textContent.length - b.textContent.length)[0]
  if (!one) return null
  const { left, top, width, height } = one.getBoundingClientRect()
  return { x: Math.round(left + Math.min(width / 2, 90)), y: Math.round(top + Math.min(height / 2, 20)) }
})()`

export async function recordPage(root, folder) {
  const file = join(folder, 'page.html')
  execFileSync(process.execPath, [join(root, 'scripts', 'example-page.mjs'), file], { cwd: root })
  const { ask, close } = await openBrowser(folder)
  try {
    await ask('Page.enable')
    await ask('Emulation.setDeviceMetricsOverride', {
      ...{ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1.5, mobile: false },
    })
    await ask('Page.navigate', { url: pathToFileURL(file).href })
    const settled = () => new Promise((resolve) => setTimeout(resolve, 700))
    await settled()
    const shots = []
    for (const { click, seconds } of MOMENTS) {
      let at = null
      if (click) {
        const { result } = await ask('Runtime.evaluate', {
          expression: placeOf(click),
          returnByValue: true,
        })
        at = result.value
        if (!at) throw new Error(`The page has nothing called ${click}.`)
        for (const type of ['mousePressed', 'mouseReleased'])
          await ask('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
        await settled()
      }
      const { data } = await ask('Page.captureScreenshot', { format: 'webp', quality: 72 })
      shots.push({ at, seconds, data })
    }
    return pageSvg(shots)
  } finally {
    await close()
  }
}

const percent = (value) => `${Number((value * 100).toFixed(2))}%`

function pageSvg(shots) {
  const total = shots.reduce((sum, { seconds }) => sum + seconds, 0)
  const starts = shots.map((_, index) =>
    shots.slice(0, index).reduce((sum, { seconds }) => sum + seconds, 0),
  )
  const rules = shots.slice(1).map((_, index) => {
    const from = percent((starts[index + 1] ?? 0) / total)
    return `@keyframes p${index + 1}{0%{opacity:0}${from}{opacity:1}}#p${index + 1}{animation:p${index + 1} ${total}s step-end infinite}`
  })
  // The pointer goes to each place before the click, so that nobody wonders why the page changed.
  const moves = [`0%{transform:translate(${WIDTH / 2}px,${HEIGHT - 80}px)}`]
  shots.forEach(({ at }, index) => {
    if (!at) return
    const before = shots.slice(0, index).findLast((one) => one.at)?.at ?? {
      x: WIDTH / 2,
      y: HEIGHT - 80,
    }
    moves.push(
      `${percent((starts[index] - 1.2) / total)}{transform:translate(${before.x}px,${before.y}px)}`,
      `${percent((starts[index] - 0.3) / total)}{transform:translate(${at.x}px,${at.y}px)}`,
    )
  })
  const images = shots.map(
    ({ data }, index) =>
      `<image id="p${index}" width="${WIDTH}" height="${HEIGHT}" href="data:image/webp;base64,${data}"/>`,
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img">
<title>wl view</title>
<desc>The page of wl view with invented projects: what needs the person, a question of one change, the results of the released ones and what the factory did.</desc>
<style>
${rules.join('\n')}
#pointer{animation:pointer ${total}s ease-in-out infinite}
@keyframes pointer{${moves.join('')}}
@media(prefers-reduced-motion:reduce){image,#pointer{animation:none!important}#p1,#p2,#p3,#pointer{opacity:0}}
</style>
<clipPath id="edge"><rect width="${WIDTH}" height="${HEIGHT}" rx="12"/></clipPath>
<g clip-path="url(#edge)">
${images.join('\n')}
<path id="pointer" d="M0 0V22L5.5 17L9 25L13 23.2L9.500 15.500H17z" fill="#171717" stroke="#fff" stroke-width="1.5"/>
</g>
<rect x=".5" y=".5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="12" fill="none" stroke="#cdbfe8"/>
</svg>
`
}
