<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write a maintenance routine**

# Write a maintenance routine

> **In short.** A routine is a command that prints small pieces of work, each one with its reason and with how to check
> it. `wl maintain` shows them, and the factory can start them.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [The file](#the-file)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

There is something that you look for every month and correct by hand: an old dependency, a flag that nobody needs, a
link that does not work.

## The file

A routine is a command that prints what it found, as a JSON list or one JSON object per line. Bind it
as `maintenance.<name>`, and [Let routines propose maintenance](../guides/maintenance.md#let-the-factory-start-them)
explains what `wl maintain` and the factory do with it. Each item has:

| Field | Value |
| --- | --- |
| `id` | What identifies the proposal in this routine: letters, digits and `. _ + / @ -`. The same `id` is always the same proposal, so include what makes it new, such as the version |
| `title` | One line, which becomes the title of the work |
| `body` | The evidence, a `Type` line such as `Type: chore`, and an `Acceptance criteria` section |
| `url` | Optional, an HTTP link with more about it |

No output means that there is nothing to propose. The command runs in the repository, has 60 seconds and must not change
anything there. `wl` rejects the whole output when one item is invalid, and treats any exit status other than 0 as a
failure. The text is data: `wl` never runs it as a command while it reads. A criterion
[checked by command](../reference/documents.md#a-spec) does run once its spec is approved, so put only values you trust
in one.

This routine proposes the removal of code that was marked as temporary. It looks for comments such as
`Remove after 2026-11-30` whose date is over. Save it as `scripts/expired.mjs`:

```js
import { execFileSync } from 'node:child_process'

let found = ''
try {
  found = execFileSync('git', ['grep', '-nE', 'Remove after [0-9]{4}-[0-9]{2}-[0-9]{2}'], {
    encoding: 'utf8',
  })
} catch (error) {
  // git grep ends with 1 when nothing matches.
  if (error.status !== 1) throw error
}
const today = new Date().toISOString().slice(0, 10)
for (const line of found.split('\n')) {
  const [, file, number, date] = /^([\w./-]+):(\d+):.*Remove after (\d{4}-\d{2}-\d{2})/.exec(line) ?? []
  if (!file || date >= today) continue
  console.log(
    JSON.stringify({
      id: `${file}-${date}`,
      title: `Remove the temporary code in ${file}`,
      body: `Type: refactor

Line ${number} of \`${file}\` marks its code as temporary until ${date}.

## Acceptance criteria
- [ ] The code marked until ${date} is gone — checked by command "! grep -n 'after ${date}' ${file}"
`,
    }),
  )
}
```

Bind it and read it:

```sh
wl config bind maintenance.expired command "node scripts/expired.mjs"
wl maintain expired
```

The [npm-updates recipe](../../recipes/npm-updates/recipe.json) is a routine too. It proposes one change
for each direct dependency with a newer version inside the range that `package.json` accepts. The
change raises the minimum of that range, and the project's setup updates the lockfile. It leaves out
major versions and what the dependencies bring with them.

## Situations that you will meet

**The same thing is proposed again and again.** The `id` changes each time. It has to be the same while the problem is
the same.

**It proposes too much.** Print only what you would do this week. A list of two hundred is one that nobody reads.

## Questions

**Can it change something while it looks?** It should not. It only looks and prints. The change is made later, with its
plan and its checks.

**Related:** [Let routines propose maintenance](../guides/maintenance.md) ·
[`wl maintain`](../reference/commands/maintain.md)

<!-- navigation: npm run docs writes it -->

---

[← Write a guide](guide.md) · [All the pages](../pages.md) · [Write a convention →](convention.md)
