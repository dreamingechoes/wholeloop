<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Checks that the builder does not see**

# Checks that the builder does not see

You will have some checks that only you know, so that a change cannot do exactly what the tests look at and nothing more.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Write them](#write-them)
- [What happens in the build](#what-happens-in-the-build)
- [Have a model write them](#have-a-model-write-them)
- [How secret they are](#how-secret-they-are)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- A spec that you have not built yet.
- Your own terminal. The session that helps you to plan is often the one that builds, so `wl` does not show them there.

## Write them

```text
$ wl plan reserve clear-dates
Reserved checks of clear-dates: ~/.local/share/wholeloop/runs/clear-dates-4c21d7/reserved
  reserved.md   the rules, with the command that checks each one
Write them there, and run wl plan reserve clear-dates --check.
…
```

One rule in each line, with a command that checks it. The files that a command needs go next to it, in any language:

```markdown
- [ ] A day with one digit has no zero before it — checked by command "node reserved/one-digit.mjs"
```

Then see what they do on the code of today, check the plan again, now with them, and approve both:

```sh
wl plan reserve clear-dates --check
wl plan check clear-dates
wl plan approve clear-dates
```

## What happens in the build

When everything else passed, `wl` opens a clean copy of those files, puts your checks there and runs them. If one fails, the
builder reads the rule, and nothing of its command or its output. After two failures of the same rule the build stops for
you, because the rule can be the one that is wrong:

| You want to | Command |
| --- | --- |
| See why it failed | `wl plan reserve <slug> --last` |
| Correct the rule | Edit it, then check and approve the plan again |
| Let the builder go on | `wl plan reserve <slug> --more` |
| Take the change as it is | `wl plan reserve <slug> --accept "<why>"` |

Do not write a value of your files in the rule, because the builder reads the rule. `--check` warns you.

## Have a model write them

```sh
wl config set reserve-model example/other --user
wl plan reserve clear-dates --write
```

A model that does not build the change writes up to three. `wl` runs them on the code of today, and another model takes away
the ones that the task does not ask for. Read them before you approve.

A policy can ask for them in every change, with nobody there:

```sh
wl policy grant --until ready --points spec,result,ready --review angles --reserved
```

If none can be written for a task, that task waits for you. The model that builds cannot be the one that writes them.

## How secret they are

They live with the records of `wl`, and never in the repository. A model on your machine that looks for them can find them,
because it can read what you can. With [an environment of its own](isolation.md#require-walls-that-hold), it cannot.

## What can go wrong

| Message | What to do |
| --- | --- |
| `Reserved checks are only for the person, because this session can be the one that builds.` | Run it in your own terminal |
| `Some rules cannot be read:` | Each one ends with `checked by command "<command>"` |
| `No reserved check holds … back.` | There is nothing to accept. Look with `wl status <slug>` |
| `The files of … changed after the check that you would accept.` | Let the builder go on, and look at the new result |

## Next

- [Review from several angles](angles.md)

<!-- navigation: npm run docs writes it -->

---

[← Review from several angles](angles.md) · [All the pages](../pages.md) · [Rules and templates →](rules-and-templates.md)
