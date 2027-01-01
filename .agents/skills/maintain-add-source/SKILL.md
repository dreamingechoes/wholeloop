---
name: maintain-add-source
description: Add a recipe to wholeloop itself, so that it reads tasks, metrics, errors, documents or flags from another service, or sends notices to it. Use when a change to this repository connects another tracker, analytics service or tool.
---

# Add a source

## When to use it

`wl` has to read from a service that has no recipe, or tell it something, and everybody should have it. A recipe for
one team goes in its own repository, as [the guide](../../../docs/extending/recipe.md) says.

## Read first

1. [Write a recipe](../../../docs/extending/recipe.md), for the file and its four rules.
2. What the point has to print: [tasks](../../../docs/extending/tracker.md),
   [metrics and flags](../../../docs/extending/metrics-and-flags.md),
   [errors and signals](../../../docs/extending/errors-and-signals.md),
   [research](../../../docs/extending/research-source.md) or [notices](../../../docs/extending/notifications.md).
3. The recipe in `recipes/` for the same point, and its case in
   [the cases of the services](../../../test/check/service-recipes.test.ts).

## Steps

1. **Read the public documentation of the service**: the address, the sign-in, how its pages follow each other and
   what it answers when it fails.
2. **Write `recipes/<name>/recipe.json`.** The name says the service and what it gives, such as `linear-issues`.
3. **Say what it needs**: `values` for what a person chooses, and `variables` for what comes from the environment.
4. **Add its sign** in `detect`, when a file, a command or a connected tool shows that a project uses the service.
5. **Add its cases**: a stand-in that answers as the service does, in the file of cases, with an entry for each point
   that reads. The rest of the cases run on it by themselves. What a recipe writes, such as a comment or a move, goes
   in [the cases of the trackers](../../../test/factory/tracker-recipes.test.ts).
6. **Give it [its class](../../../src/contracts/stability.ts)**, and add its row to the table of [every part of the work](../../../docs/extending/recipe.md#every-part-of-the-work).
   Its last column says "Not yet" until somebody tries it with a real account.
7. **Write the generated parts again**, which count the recipes: `npm run docs:examples` and `npm run record -- setup`.

## Easy mistakes

- **Code in `src` for one service.** A recipe is only a file. If yours needs a change in `src`, the point is what is
  missing something, and that is another change.
- **An empty list when the read failed.** It would mean that there is nothing to do. End with an error.
- **The answer of the service in an error.** It can hold private data. Say the status and nothing else.
- **Only the first page.** The cases have more than one.
- **A task without `author`.** Without it, the factory starts it only for a person who trusts anyone.
- **A queue without `tasks.item`.** `wl` reads each task again before others see the work.
- **A list of a place that does not exist.** When the service answers it with an empty list, ask first whether the
  place is there.

## Prove it

```sh
npx vitest run test/check test/factory/tracker-recipes.test.ts test/docs
npm run check
```
