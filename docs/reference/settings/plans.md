<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of research, plans and goals**

# Settings of research, plans and goals

Where a research looks, which templates a document follows and when a goal ends.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Research](#research)
- [Templates](#templates)
- [Goals](#goals)
- [After the release](#after-the-release)
- [Examples](#examples)
<!-- end of the contents -->

## Research

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `research-sources` | [Where a research looks](../../steps/research.md#make-it-yours). Unset is everywhere | Names with commas, as in `repository,decisions` | Unset | This repository |
| `research-required` | The sources without which a brief is not finished. Yours are added to the ones of the team | Names with commas, as in `usage,decisions` | Unset | Anyone |
| `research-angles` | Whether [each source has its own reader](../research.md#one-reader-for-each-source) | `on` or `off` | `off` | Anyone |
| `research-parallel` | How many readers work at the same time | From `1` to `6` | `6` | Anyone |
| `verify-research` | Whether another model [checks the sources of a brief](../research.md#a-second-model-that-reads-the-sources) | `on` or `off` | `off` | Anyone |

## Templates

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `spec-template` | The [sections of a spec](../../guides/rules-and-templates.md#use-your-own-templates) | A Markdown file, as in `docs/spec.md`, or `built-in` | `built-in` | Anyone |
| `prd-template` | The sections of a PRD | A Markdown file, as in `docs/prd.md`, or `built-in` | `built-in` | Anyone |
| `issue-template` | The sections of a [published issue](../../steps/slice.md#publish-it-for-your-team) | A Markdown file, as in `docs/issue.md`, or `built-in` | `built-in` | Anyone |
| `signal-template` | The sections of the task of a signal | A Markdown file, as in `docs/bug.md`, or `built-in` | `built-in` | Anyone |
| `pr-template` | The description of a pull request. `detect` uses the file that your code host reads | `detect`, `built-in` or a Markdown file | `detect` | Anyone |

## Goals

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `goal-readings` | How many times a [goal](../../guides/goals.md#agree-the-goal) reads its number in the same commit. The middle one counts | A whole number, as in `5` | `3` | This repository |
| `goal-patience` | How many [attempts in a row](../../guides/goals.md#make-an-attempt) without a gain end a goal | A whole number, as in `3` | `2` | This repository |
| `goal-files` | The files that decide [how a goal is measured](../../guides/goals.md#make-an-attempt) and that its command does not name. An attempt that changes one stops for you | Paths with commas, as in `scripts/measure/**`, or `none` | `none` | This repository |

## After the release

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `checkpoints` | The days when [a released change is looked at again](../measures.md#the-dates) | Days after the release, as in `D+7, D+30`, or `none` | `none` | This repository |
| `site` | The address of production, which a rehearsal changes for the one of the preview | An address, as in `https://example.com` | Unset | This repository |
| `preview-header` | The header that opens a protected preview. Its value stays in the variable | A header and a variable, as in `x-preview-bypass:PREVIEW_SECRET`, or `none` | `none` | This repository |

## Examples

### Your plans always need a section of yours

```sh
wl config set spec-template docs/spec.md --shared
```

Each new plan has your sections, for example one about accessibility, and is not complete while they are empty.

### No decision without the numbers of use

```sh
wl config set research-required usage --shared
```

A research does not end until the source `usage` answers. If it cannot today, somebody has to say why.

### Every change is looked at after a week and after a month

```sh
wl config set checkpoints D+7,D+30
```

`wl next` tells you on those days that the change waits for your decision. Without it, you have to remember, unless its
plan has dates.

### An attempt after another gives nothing

```sh
wl config set goal-patience 3 --shared
```

A goal stops after three attempts in a row without a gain, and not after two.

When `site` is set, `wl discover start`, `wl frame start` and `wl plan start` print it, so that a research can look at
what the project serves today.

<!-- navigation: npm run docs writes it -->

---

[← Settings of approvals and budgets](approvals.md) · [All the pages](../../pages.md) · [Settings of the checks →](checks.md)
