<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl release**

# wl release

> **In short.** Records that a change was merged, writes its notes from what was proven, and says what comes next.

<!-- generated: usage -->

```text
wl release <slug or pull request> [--json]
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

- After every merge of something that you built with `wl`. What the change did can only be measured from here.

## In your client

```text
I merged it. Record the release of clear-dates.
```

## In a terminal

```text
$ wl release clear-dates
# feat(dates): name the month

Everybody reads the date of an invoice the same way.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1

## What changes
Everybody reads the date of an invoice the same way.

## Verified by wl
- The month has its name — test "the month has its name" passed in test; test "the month has its
  name" fails without the change, passes with it

Approvals: spec-and-result. Verify: standard.

## Checked by the person
Checked by the person: An invoice is easy to read — checked by the person (met). I read three

## Before release

- [ ] Set flag.new-dates to 25%.

Warning: before-release items left unchecked: Set flag.new-dates to 25%.
No deployment statuses or check runs for 9f2c41b.
To clean up the local build:
  wl clean clear-dates
The merged branch is still on origin. To remove it:
  git push origin --delete feat/clear-dates
Next: inspect the rollout with /wl-rollout clear-dates.
```

The notes are yours to use: copy them where your team announces a release. What was left without proof or without a look
is there too.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/release@1` or `wholeloop/outside-release@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | It is not merged yet. | Merge the pull request first. This command only reads it |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Release a change](../../steps/release.md) · [`wl rollout`](rollout.md) · [`wl learn`](learn.md)

<!-- navigation: npm run docs writes it -->

---

[← wl goal](goal.md) · [All the pages](../../pages.md) · [wl rollout →](rollout.md)
