---
name: maintain-add-setting
description: Add a setting to wholeloop itself, with its values, its default, its explanation and its tests. Use when a change to this repository gives a person or a team a new choice in wl config.
---

# Add a setting

## When to use it

People want `wl` to do something in different ways, and none of them is wrong. A guarantee is never a setting: see
[what never changes](../../../docs/concepts.md#what-never-changes).

## Read first

1. [Settings](../../../docs/reference/settings.md), for who can set one and which place wins.
2. [The shape of a setting](../../../src/check/settings/setting.ts).
3. The file of `src/check/settings/` where yours belongs, and the code that reads its neighbours.

## Steps

1. **Choose its name**, in the words that a person uses, and its default. With the default, `wl` does what it did
   before.
2. **Declare it** in the file of its subject in `src/check/settings/`: when it matters, who can set it, its default,
   its help and how a value is read. `wl config` and the pages read it from there. Give it [its class](../../../src/contracts/stability.ts) too.
3. **Read it where it decides something**, in the same way as its neighbours, which also says which place wins. One
   of the factory goes in the list of [its settings](../../../src/factory/settings.ts) too.
4. **Test both sides**: what happens with it and without it, in the test of the part that uses it. A value that is
   wrong is refused with what to write instead. `test/check/settings.test.ts` has lists of all of them.
5. **Add its row** to the page of its subject in `docs/reference/settings/`, with a value that can be copied. Name it
   in the guide of the task where somebody would want it.
6. **Write the generated parts again**: `npm run docs:examples`, which also runs `npm run docs`.

## Easy mistakes

- **A default that changes what people have.** That is a decision, and it needs its own issue.
- **A setting that nobody reads.** Search for its name in `src`: it has to be somewhere besides its declaration.
- **A value that never arrives.** When a command of the person receives it, one that they bound before does not know
  it. Say in its page what they have to do.
- **A setting of a repository that names a program.** Opening a clone must never run what somebody else chose.
- **Two settings that contradict each other.** Say in the help of the new one which of them wins.
- **A `parse` that accepts an empty text** when that means nothing.

## Prove it

```sh
npx vitest run test/check test/docs
npm run check
```
