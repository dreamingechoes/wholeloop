<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-qa**

# wl-qa

> **In short.** Ask for evidence about a build or a pull request before a review.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-qa clear-dates` | `$wl-qa clear-dates` | `@wl-qa clear-dates` |

## What it asks you

Give the build slug or pull request. For an outside change, confirm that you trust its code
before running it. A build has already run the checks on those files.

## What it leaves

The [acceptance table](../../steps/qa.md), the notices and the cases that need attention.
To see the last report again, run `wl qa show clear-dates`.

## What it never does

It cannot approve a change, correct the build or publish a pull request.

<!-- navigation: npm run docs writes it -->

---

[← wl-build](wl-build.md) · [All the pages](../../pages.md) · [wl-review →](wl-review.md)
