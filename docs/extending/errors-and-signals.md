<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Read errors and signals**

# Read errors and signals

> **In short.** With one command that prints a list, `wl` knows what goes wrong: the errors that appeared after a
> release, or the failures that deserve a task.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Read new errors](#read-new-errors)
- [Write a source of signals](#write-a-source-of-signals)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You want [new errors beside the numbers of a change](../guides/launch.md#see-the-new-errors), or
[tasks made from what fails](../guides/signals.md). The same command can do both.

## Read new errors

`wl rollout` and `wl learn` can show the [errors that appeared after a release](../guides/launch.md#see-the-new-errors).
Bind the command that asks your error tracker:

```text
wl config bind errors.read command "node bin/errors.mjs"
```

`wl` runs it with these variables:

- `WHOLELOOP_ERRORS_FROM` is when the change reached people, and `WHOLELOOP_ERRORS_TO` is now.
- `WHOLELOOP_RELEASE_COMMIT` is the commit that was merged.

It prints a JSON list, or an object with the list in `errors`:

| Field | What it holds |
| --- | --- |
| `id` | The identifier in the tracker, with letters, digits and any of `._:/-` |
| `title` | One line. `wl` cuts it at 120 characters |
| `count` | How often it happened in the period |
| `firstSeen` | When the tracker first saw it, as an ISO date with its time |
| `people` | Optional: how many people it reached |
| `location` | Optional: the file, with or without a line |
| `url` | Optional: the address of the error |

Print the errors that were there before too. `wl` compares `firstSeen` with the release, lists the
new ones and counts the rest. It ignores every other field, and never repeats the output of a
command that fails.

This example works with a tracker that has an HTTP interface. Adapt the paths and the names of the
fields to yours:

```js
#!/usr/bin/env node
// Prints the errors of a period. ERRORS_URL and ERRORS_TOKEN come from the environment.
const { ERRORS_URL, ERRORS_TOKEN, WHOLELOOP_ERRORS_FROM, WHOLELOOP_ERRORS_TO } = process.env
const period = new URLSearchParams({ from: WHOLELOOP_ERRORS_FROM, to: WHOLELOOP_ERRORS_TO })

const response = await fetch(`${ERRORS_URL}/api/issues?${period}`, {
  headers: { authorization: `Bearer ${ERRORS_TOKEN}` },
})
// A failed request has to end with an error. An empty list would say that nothing is new.
if (!response.ok) throw new Error(`The tracker answered ${response.status}`)

const issues = await response.json()
console.log(
  JSON.stringify(
    issues.map((issue) => ({
      id: issue.key,
      title: issue.message,
      count: issue.events,
      people: issue.users,
      firstSeen: issue.first_seen,
      location: issue.file,
      url: issue.link,
    })),
  ),
)
```

Keep the token in the environment or in the keyring of the system, and never in the command of the
binding. When a tool of the client reads the tracker, bind it instead. `--value` says where the list
is in its result, and `--fields` how the tool calls each field:

```text
wl config bind errors.read tool tracker.search --args '{"since":"{since}","release":"{commit}"}' --value '$.issues' --fields '{"id":"key","title":"message","firstSeen":"first_seen"}'
```

## Write a source of signals

A source tells `wl` what goes wrong somewhere: errors of an application, issues that people report, or the failures of a
job. [Turn what goes wrong into tasks](../guides/signals.md#choose-what-happens-next) explains what happens with them.
Bind a command as `signals.<name>`, with as many sources as you need. It prints a JSON list, one JSON object per line,
or an object with the list in `errors`:

| Field | What it holds |
| --- | --- |
| `id` | Always the same for the same failure, with letters, digits and any of `._:/@+-`. `number` works too |
| `title` | One line. `wl` cuts it at 120 characters |
| `count`, `people` | Optional: how often it happened, and how many people it reached |
| `firstSeen`, `lastSeen` | Optional: ISO dates. `lastSeen` helps to know whether a correction worked |
| `location`, `url` | Optional: the file, and an HTTP address with more |
| `labels` | Optional: names, or objects with a `name`. A rule can use them |
| `details` | Optional: more text, up to 4000 characters. `body` works too. It stays on your machine unless [you allow it](../guides/signals.md#choose-what-happens-next) |
| `task` | Optional: the id or the address of the task that it already has |

The command runs in the repository and has 60 seconds. `WHOLELOOP_ERRORS_FROM` is a week ago and
`WHOLELOOP_ERRORS_TO` is now. `wl` ignores every other field. One invalid entry, or an exit status other than
0, refuses the whole reading, so what `wl` knew stays. Print the failures of the whole period, and not only the
new ones: one that is missing from the list has stopped.

**An HTTP interface.** The [command of `errors.read`](#read-new-errors) is valid here as it is:

```sh
wl config bind signals.app-errors command "node bin/errors.mjs"
wl config set signals.app-errors.when "people >= 5 or count >= 50"
```

**A tracker.** Its issues already are tasks, so `wl` makes no copies of them:

```sh
wl config bind signals.reports command "gh issue list --label bug --limit 200 --json number,title,body,url,labels"
wl config set signals.reports.when "labels has confirmed"
```

**A log file.** This one reads lines such as `2027-01-12T02:00:09Z ERROR The file 1902 has no rows`. The numbers
change each time, so the `id` leaves them out. Save it as `scripts/job-failures.mjs`, with the path of the file in
`JOB_LOG`:

```js
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const found = new Map()
for (const line of readFileSync(process.env.JOB_LOG, 'utf8').split('\n')) {
  const [, at, title] = /^(\S+) ERROR (.+)$/.exec(line) ?? []
  if (!title || Date.parse(at) < Date.parse(process.env.WHOLELOOP_ERRORS_FROM)) continue
  const id = createHash('sha256').update(title.replace(/\d+/g, '#')).digest('hex').slice(0, 12)
  const { count = 0, firstSeen = at } = found.get(id) ?? {}
  found.set(id, { id, title, count: count + 1, firstSeen, lastSeen: at, labels: ['nightly-import'] })
}
console.log(JSON.stringify([...found.values()]))
```

Then bind it and look at what it says:

```sh
wl config bind signals.nightly-import command "node scripts/job-failures.mjs"
wl signals nightly-import
```

A source without a command, such as `wl config bind signals.support person "the shared inbox"`, is only a
reminder: `wl signals` says where to look, and does not read it.

## Situations that you will meet

**The same failure appears as a hundred.** Its `id` has something that changes, as a date or a number. Leave that out,
as the example of the log file does.

**The list has the names of your customers.** Do not print them. `wl` needs how many people, and not who.

**There is nothing that a program can read.** Bind it to a person. `wl signals` then says where to look.

## Questions

**Can the text of an error do harm?** Anybody who uses your product can write part of it. `wl` treats it as data, and
[says what such a text can do](../reference/turns.md#what-a-text-from-outside-can-do). Read the changes that come from
it.

**Related:** [Turn what goes wrong into tasks](../guides/signals.md) · [Follow a launch](../guides/launch.md) ·
[Write a recipe](recipe.md)

<!-- navigation: npm run docs writes it -->

---

[← Create a board](board.md) · [All the pages](../pages.md) · [Have it tell you somewhere else →](notifications.md)
