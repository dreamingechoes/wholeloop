<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Create a board**

# Create a board

> **In short.** With one command, the numbers of a change appear as a board in the tool where your team already looks.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Your command](#your-command)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You use [the board of a launch](../guides/launch.md#put-the-numbers-on-a-board), and you copy it by hand each time. Your
tool has to let a program create a board.

## Your command

`wl learn <slug> --board --create` sends the [board of a launch](../guides/launch.md#put-the-numbers-on-a-board)
to the tool where your team follows its numbers. Bind the command that knows that tool:

```text
wl config bind board.publish command "node bin/board.mjs"
```

`wl` runs it after the person approved the preview, with these variables:

- `WHOLELOOP_BOARD_JSON` is the board as data: the `board` of `wl learn <slug> --board --json`.
- `WHOLELOOP_BOARD_FILE` is the same board as Markdown.
- `WHOLELOOP_BOARD_KEY` is the same in every attempt. Use it to find a board that already exists,
  because a first run can create one and fail before `wl` records it.
- `WHOLELOOP_BOARD_URL` is the recorded address, and it is empty the first time.

The last line that the command prints must be the link of the board. A command that fails or prints
no link is not recorded, and the next run repeats it with the same key.

This example works with a tool that has an HTTP interface for boards. Adapt the paths and the names
of the fields to yours, and keep the search by key:

```js
#!/usr/bin/env node
// Creates or updates the board of a launch. BOARDS_URL and BOARDS_TOKEN come from the environment.
import { readFileSync } from 'node:fs'

const { BOARDS_URL, BOARDS_TOKEN, WHOLELOOP_BOARD_JSON, WHOLELOOP_BOARD_KEY } = process.env
const board = JSON.parse(readFileSync(WHOLELOOP_BOARD_JSON, 'utf8'))

async function api(method, path, body) {
  const response = await fetch(`${BOARDS_URL}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${BOARDS_TOKEN}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`)
  return response.json()
}

// The names of the metrics are the ones of the plan, so the tool needs an event for each of them.
const charts = board.metrics
  .filter((metric) => !metric.reader)
  .map(({ metric, kind, baseline, target }) => ({
    title: metric,
    event: metric,
    section: kind === 'guardrail' ? 'Guardrails' : 'Adoption',
    lines: [
      { label: `Baseline (${baseline.label})`, value: baseline.value },
      { label: `Target: ${target.text}`, value: target.value },
    ].filter(({ value }) => value !== null),
  }))
const notes = board.metrics
  .filter((metric) => metric.reader)
  .map(({ metric, reader, reading, target }) => ({
    title: metric,
    text: `Read by ${reader}. Target: ${target.text}. Latest: ${reading?.value ?? 'not read yet'}`,
  }))
const content = {
  key: WHOLELOOP_BOARD_KEY,
  title: board.title,
  description: board.goal,
  charts,
  notes,
  marks: board.marks.map(({ on, exposure }) => ({ date: on, label: `${exposure}%` })),
}

const [existing] = await api('GET', `boards?key=${encodeURIComponent(WHOLELOOP_BOARD_KEY)}`)
const saved = existing
  ? await api('PUT', `boards/${existing.id}`, content)
  : await api('POST', 'boards', content)
console.log(saved.url)
```

Keep the token in the environment or in the keyring of the system, and never in the command of the
binding. When a tool of the client can create boards, bind it instead:

```text
wl config bind board.publish tool boards.save --args '{"key":"{board-key}","url":"{board-url}","title":"{board-title}","text":"{board-markdown}"}' --value '$.url'
```

The arguments can also use `{board-json}` and `{board-file}`. The tool has to update the board that
has the same key or address. If yours always creates a new one, use a command.

## Situations that you will meet

**It creates another board each time.** The command does not look for the key first. Search before you create, as the
example does.

**The charts are empty.** The names of the metrics are the ones of the plan. Your tool needs an event with that name.

## Questions

**Does it read the numbers from the board?** No. It only draws. The numbers come from
[their own commands](metrics-and-flags.md).

**Related:** [Follow a launch](../guides/launch.md) · [`wl learn`](../reference/commands/learn.md)

<!-- navigation: npm run docs writes it -->

---

[← Connect metrics and flags](metrics-and-flags.md) · [All the pages](../pages.md) · [Read errors and signals →](errors-and-signals.md)
