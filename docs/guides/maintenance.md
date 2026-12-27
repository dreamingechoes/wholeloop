<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Let routines propose maintenance**

# Let routines propose maintenance

> **In short.** A routine is a command that finds small work which nobody asks for, such as an old dependency. `wl`
> shows its proposals, and you or the factory start them.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [See what it proposes](#see-what-it-proposes)
- [Let the factory start them](#let-the-factory-start-them)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

Everybody agrees that it should be done and nobody does it: updates, code that was marked as temporary, a list that grew
old.

A routine: a command that prints proposals with their evidence. There is a recipe for npm projects, and
[any command can be one](../extending/routine.md).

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

Nothing starts by itself. `wl maintain start dependencies left-pad` plans it like any other change, and this leaves it
out:

```text
$ wl maintain dismiss dependencies left-pad --reason "We remove it this month"
Dismissed left-pad. The routine dependencies will not propose it again.
```

## Let the factory start them

```sh
wl policy grant --points spec,result --kinds chore --maintain dependencies=2
```

It starts at most two in seven days, and none while two of them wait for your review. They go after the queue and always
end in a draft. If the command of the routine changes, the factory stops using it until you grant a policy again.

## Situations that you will meet

**It proposes twenty things on the first day.** Start two, and see how much work each one is. The rest stay in the list
and are not repeated.

**An update breaks something.** The checks say so, and the change stops as any other. Read the failure and decide
whether it is worth it now.

**You never want a proposal again.** Dismiss it with its reason. A new version of the same dependency is another
proposal.

## Questions

**When does it look?** When you run `wl maintain`, and at each pass of the factory if its policy allows it.

**How is it different from a tool that opens update requests?** Each one is a change like the others: with its plan,
your checks and its evidence. And a routine can look for anything that a command can find.

| When it says | Do this |
| --- | --- |
| `There is no maintenance routine named ….` | Bind it, or look at the names with `wl maintain` |
| `Another wl command is changing the maintenance proposals.` | Try again in a moment |

**Related:** [Write a maintenance routine](../extending/routine.md) · [Turn what goes wrong into tasks](signals.md) ·
[`wl maintain`](../reference/commands/maintain.md)

<!-- navigation: npm run docs writes it -->

---

[← Turn what goes wrong into tasks](signals.md) · [All the pages](../pages.md) · [Answer what it asks →](answer.md)
