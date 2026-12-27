<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write a guide**

# Write a guide

> **In short.** A guide is a short text that a model reads before a step. Yours can add what only your team knows, or
> take the place of the one that `wl` has.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [The files](#the-files)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

The model does each step well, and not in your way: it writes the tests at the end, or it does not know that amounts are
in cents.

**A rule of the repository goes first.** If everybody should follow it, also people, write it
[there](../guides/rules-and-templates.md). A guide is for how a model works.

## The files

A [guide](../guides/models.md#choose-the-guide-that-a-model-reads) is a folder with one Markdown file for each step:
`plan.md`, `build.md`, `frame.md` or `discover.md`, and `reserve.md` for the model that writes
[reserved checks](../guides/reserved-checks.md#write-them). A step without a file reads the standard guide. Put the
folder in `.wholeloop/guides/` to share it with the repository, or in `~/.wholeloop/guides/` to have it in every
repository of yours.

A team usually wants to add what only it knows. With `extends`, its text goes after the guide it names. This one is
`.wholeloop/guides/payments/build.md`:

```markdown
---
about: How we build changes in payments
extends: standard
---

Amounts are integers in cents. Look for the rounding rule in `src/money/` before you write one.
A change to a charge needs a test for a repeated request.
```

```sh
wl guides payments build
wl config set guides "*=payments" --shared
```

`wl guides <name> <step>` prints the whole text that a model would read. Commit the folder before a build starts,
because a build reads the guides of its base commit.

Without `extends`, the text takes the place of the standard one. That is what a small model needs: a few rules that it
can follow, and its context left for the code. This one is `~/.wholeloop/guides/short-own/build.md`:

```markdown
---
about: Building with a small model
---

1. Read the spec and only the files that it names.
2. Write the test of one criterion. Run it and see it fail.
3. Change the code until that test passes. Then take the next criterion.
4. Do not change a test to make it pass, and do not edit files that the spec does not need.
5. Run the checks as the skill says, and correct the first failure before you read the next one.
```

```sh
wl config set guides "local/*=short-own" --user
```

- **Say what a model would do wrong without it.** Every line takes context in every step.
- **Leave the commands to the skill.** It says which `wl` command comes next, and is the same for every model.
- **Copy the standard one to begin.** `wl guides standard build` prints it.
- **Keep it under 20,000 characters.** `about` is required, and `extends` names one guide.

## Situations that you will meet

**It is not read.** `wl guides` says who reads each one. A build reads the guides that were in the main branch when it
started, so commit it first.

**It got worse with your guide.** It happens: longer is not better. We measured a short and a long one, and neither did
better than the standard. Take out every line that the model would do anyway.

## Questions

**Can it give the model a permission?** No. It is only text. What a step may do does not change.

**Can I have one for a small model only?** Yes. `wl config set guides "local/*=short-own" --user` chooses by the name of
the model.

**Related:** [Choose models](../guides/models.md) · [`wl guides`](../reference/commands/guides.md)

<!-- navigation: npm run docs writes it -->

---

[← Write an angle](angle.md) · [All the pages](../pages.md) · [Write a maintenance routine →](routine.md)
