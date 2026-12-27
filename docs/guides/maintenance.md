<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Let routines propose maintenance**

# Let routines propose maintenance

You will have the small work that nobody asks for, such as old dependencies, proposed on its day.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [See what it proposes](#see-what-it-proposes)
- [Let the factory start them](#let-the-factory-start-them)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

A routine: a command that prints proposals with their evidence. There is a recipe for npm projects, and [any command can be
one](../extending/routine.md).

```sh
wl config apply npm-updates
```

## See what it proposes

```text
$ wl maintain
dependencies: 1 open
  left-pad  Update left-pad to 1.3.0
…
$ wl maintain show dependencies left-pad
# Update left-pad to 1.3.0

Type: chore

left-pad 1.1.0 is behind.

## Acceptance criteria
- [ ] The tests pass — checked by test "the year is written"
…
```

Nothing starts by itself. `wl maintain start dependencies left-pad` plans it like any other change, and this leaves it out:

```text
$ wl maintain dismiss dependencies left-pad --reason "We remove it this month"
Dismissed left-pad. The routine dependencies will not propose it again.
```

## Let the factory start them

```sh
wl policy grant --points spec,result --kinds chore --maintain dependencies=2
```

It starts at most two in seven days, and none while two of them wait for your review. They go after the queue and always end
in a draft. If the command of the routine changes, the factory stops using it until you grant a policy again.

## What can go wrong

| Message | What to do |
| --- | --- |
| `There is no maintenance routine named ….` | Bind it, or look at the names with `wl maintain` |
| `Another wl command is changing the maintenance proposals.` | Try again in a moment |

## Next

- [Write a maintenance routine](../extending/routine.md)

<!-- navigation: npm run docs writes it -->

---

[← Turn what goes wrong into tasks](signals.md) · [All the pages](../pages.md) · [Answer a run →](answer.md)
