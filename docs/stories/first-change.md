<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Stories](../pages.md#stories) › **Your first change**

# Your first change

> **In short.** You start with an empty terminal and end with a pull request. The change is tiny on purpose, so that you
> can look at what happens around it. What `wl` prints here comes from doing it in this same project.

You need [`wl` installed](../getting-started.md#install-it), Git and a client that already works. Use a project of your
own if you prefer: the steps are the same.

<!-- contents: npm run docs writes them -->
## Table of contents

- [1. Have a project](#1-have-a-project)
- [2. Get it ready](#2-get-it-ready)
- [3. Say what you want](#3-say-what-you-want)
- [4. Read the plan, and approve it](#4-read-the-plan-and-approve-it)
- [5. It is built](#5-it-is-built)
- [6. Accept it](#6-accept-it)
- [7. Have it read by somebody else](#7-have-it-read-by-somebody-else)
- [8. The pull request](#8-the-pull-request)
- [What just happened](#what-just-happened)
<!-- end of the contents -->

## 1. Have a project

This one is a function that writes the title of a note, with one test. Paste it in a terminal:

```sh
mkdir titles
cd titles
git init --initial-branch=main
cat > package.json <<'END'
{
  "name": "titles",
  "private": true,
  "scripts": { "test": "node --test --test-reporter=spec" }
}
END
cat > title.js <<'END'
// Writes the title of a note.
module.exports = (text) => text.trim()
END
cat > title.test.js <<'END'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const title = require('./title.js')

test('takes away the spaces around', () => assert.equal(title(' My note '), 'My note'))
END
git add -A
git commit -m "chore: start the titles"
```

For the pull request, it also has to be on your code host. With GitHub:
`gh repo create titles --private --source . --push`.

## 2. Get it ready

```sh
wl setup
```

It reads the project and finds that `npm test` is how a change is checked. It asks a few things, each with a recommended
answer. **Press Enter to all of them**, read what it will write and say `y`.

![A recording of wl setup in an invented repository: what is ready, its questions with their recommended answers, and everything that it will write](../images/setup.svg)

It also puts the skills in your client, and prints one line that lets the client run `wl` without asking you each time.
Add it where it says. Then see whether a change can be built here:

```sh
wl setup --try
```

It makes a copy, runs the test and removes the copy. When it ends with *A build can work here*, go on. If not, it says
what failed, and [these are the usual reasons](../getting-started.md#what-can-go-wrong).

## 3. Say what you want

Open your client in that folder, and type it in your own words:

| Claude Code | Codex | OpenCode (*experimental*) |
| --- | --- | --- |
| `/wl-plan Remove the double spaces of a title` | `$wl-plan Remove the double spaces of a title` | `@wl-plan Remove the double spaces of a title` |

It reads the code first. Your sentence leaves things open, so it asks you, or says what it supposed.

These are the answers of three real sessions with the same request. We translated two of them and cut some lines, and a
model does not say it twice in the same way.

**Claude Code** had written the plan, and said what it chose for you:

> - "Double spaces" includes any group of two or more, so three spaces also become one.
> - Tabs and line breaks inside the title are not touched (criterion 3, the one that you should look at most).
>
> There are no open questions. Do you approve it, or do I change something?

**Codex** did the same, and said what it left out:

> I supposed that "double" includes any sequence of two or more normal spaces. Tabs and line breaks inside stay out of
> scope. Do you approve the spec?

**OpenCode** (*experimental*) supposed the opposite about tabs, and said it too:

> Assumption to confirm: "double spaces" means any run of whitespace (tabs included) collapses to one space, not only
> the space character. If you meant literal spaces only, I'll drop the tab criterion.

Your sentence did not say what happens with a tab, and here you find out before any code exists.

Answer as you would answer a colleague. If you do not know, say so.

## 4. Read the plan, and approve it

It shows you something like this:

```markdown
## Goal
A title never has two spaces together, wherever it was copied from.

## Acceptance criteria
- [ ] There is one space between two words — checked by test "leaves one space between words"
- [ ] The spaces around are still taken away — checked by test "takes away the spaces around"

## Out of scope
- The titles that are already stored.
```

Read only the criteria, and ask yourself: *if these are true, am I happy?* Each one ends with how it will be proven, in
this case by a test with that name.

> **You decide.** Say *yes*. Or say what is missing, as *a tab is a space too*, and it corrects the plan and shows it
> again.

## 5. It is built

The model goes on by itself, or tells you the command to type: `/wl-build tidy-titles` in Claude Code,
`$wl-build tidy-titles` in Codex, `@wl-build tidy-titles` in OpenCode (*experimental*). It works in a folder of its own,
so you can go on with yours.

Here comes the interesting part. Suppose that its first version is this one. It looks right:

```js
module.exports = (text) => text.trim().replace('  ', ' ')
```

`wl` runs the tests, and it is not:

```text
$ wl check --for tidy-titles
✗ test  0.3s
    ✖ leaves one space between words (0.4ms)
…
FAIL (1 of 1 checks)
Criteria:
  ✗ There is one space between two words: test "leaves one space between words" failed in test
  ✓ The spaces around are still taken away: test "takes away the spaces around" passed in test
Attempt 1 of 3.
```

That line only corrects the first pair of spaces. Nobody has to notice it, and the model cannot say that it is done. It
reads the failure, corrects it and `wl` runs everything again:

```text
$ wl build finish tidy-titles
Last check (attempt 2 of 3): ✓ test
Criteria:
  ✓ There is one space between two words: test "leaves one space between words" passed in test; test
    "leaves one space between words" fails without the change, passes with it
  ✓ The spaces around are still taken away: test "takes away the spaces around" passed in test; test
    "takes away the spaces around" passes with and without the change
title.js      | 2 +-
 title.test.js | 1 +
 2 files changed, 2 insertions(+), 1 deletion(-)
…
```

Look at what it says of each criterion. The first test **fails without the change**, so it proves something. The second
one passed before too. It proves that nothing was broken, and `wl` tells you that difference.

## 6. Accept it

> **You decide.** It shows you the files that changed and what was proven. Say *yes*.

It is the second and last time that it waits for you. After it, the commit has exactly the files that passed:

```text
$ wl build commit tidy-titles --message "fix(titles): leave one space between words"
Committed 9f2c41b on feat/tidy-titles. Open a pull request with wl pr tidy-titles.
```

## 7. Have it read by somebody else

Open **a new session**, so that it does not remember how the change was written. You can even open another client:

| Claude Code | Codex | OpenCode (*experimental*) |
| --- | --- | --- |
| `/wl-review tidy-titles` | `$wl-review tidy-titles` | `@wl-review tidy-titles` |

For something so small it usually finds nothing, and says it in one line. That is a good answer.

## 8. The pull request

```text
$ wl pr tidy-titles
Opened a draft pull request: https://github.com/example/dates/pull/1
```

Open that address. The description already says why, how each criterion was proven and which checks ran. Merge it when
you like it, and tell the client: *I merged it*. Or in a terminal:

```text
$ wl release tidy-titles
# fix(titles): leave one space between words

A title never has two spaces together, wherever it was copied from.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1
…
## Verified by wl
- There is one space between two words — test "leaves one space between words" passed in test; test
  "leaves one space between words" fails without the change, passes with it
- The spaces around are still taken away — test "takes away the spaces around" passed in test; test
  "takes away the spaces around" passes with and without the change
…
To clean up the local build:
  wl clean tidy-titles
…
Next: once the change has had time to show its effect, /wl-learn tidy-titles
```

## What just happened

You wrote two sentences and said *yes* twice. This is everything that `wl` kept, and what anybody can read later:

```text
$ wl log tidy-titles
tidy-titles

2026-12-07
  09:14  Plan started: Remove the double spaces of a title
  09:14  Guide of the plan: standard
  09:28  Spec approved by the person
  09:35  Build started on feat/tidy-titles
  09:35  Guide of the build: standard
  09:42  Check 1 failed: test; There is one space between two words
  09:49  Check 2 passed
  10:10  Committed 9f2c41b
  10:17  Pull request opened: https://github.com/example/dates/pull/1 · Seen on the code host
  10:24  Merged as 9f2c41b
```

**To go on:**

- Do the same with something real, small and boring. The first five changes teach you more than these pages.
- When you catch yourself saying *yes* without reading, let one of the two go: `wl config set approvals spec`.
- For an idea that does not fit in one change, read [the next story](large-idea.md).

<!-- navigation: npm run docs writes it -->

---

[← Glossary](../glossary.md) · [All the pages](../pages.md) · [A change through the full flow →](full-flow.md)
