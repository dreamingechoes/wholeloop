<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Release with nobody there**

# Release with nobody there

You will have a merged change reach more people step by step, go back by itself when a number is bad, and end with a
decision.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Give people the change](#give-people-the-change)
- [Decide on its numbers](#decide-on-its-numbers)
- [Keep some of it with a person](#keep-some-of-it-with-a-person)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- [Merging with nobody there](merge-alone.md), or merging yourself: leave `merge` out and the policy goes on after you.
- A [rollout](../reference/documents.md#a-rollout) in the plan, with a guardrail in each step.
- The commands that [read and change your flag](../extending/metrics-and-flags.md).

## Give people the change

```sh
wl config bind flag.search command "flags read search" --change "flags set {flag} --percent {percent} --only-from {from}"
wl policy grant --until exposed --points spec,result,ready,merge,release,expose --review angles --expose search=50
```

`release` records the merge once your host says that the deployment ended well. `expose` takes the steps, up to the
percentage that you write. Here the step to 100 stays with you.

| What it reads | What it does |
| --- | --- |
| Every number is met, every guardrail holds and the time of the step has passed | Takes the next step, and reads the flag again |
| A number is not met yet | Waits |
| A guardrail is broken | Goes back at once, takes no more work and tells you |
| There is no data, or a person has to look | Stays where it is, and tells you once |
| Somebody else moved the flag | Leaves it there, and tells you once |

A step lasts `expose-wait` hours at least, or as long as the window of its numbers. After it went back, only you widen it
again. Messages to people are written and never sent.

## Decide on its numbers

```sh
wl policy grant --until learned --points spec,result,ready,merge,release,learn --review angles --follow-ups
```

It is a rule, and no model takes part:

| What the last reading says | What is decided |
| --- | --- |
| Every target was reached, and every guardrail held | Keep |
| A target was not reached, and every guardrail held | Iterate |
| A guardrail is broken | Remove |
| A number is missing, or a person has to look | It is yours |

With `--follow-ups`, iterate and remove become a task with the numbers in it. `--iterations` says how many in a row, two
without it. `wl learn <slug> --decision <keep|iterate|remove> --note "<why>"` replaces the decision with yours at any moment.

## Keep some of it with a person

```sh
wl config set policy-person release,expose --shared
```

## What can go wrong

| Message | What to do |
| --- | --- |
| `No command reads … here.` | Bind the flag, then grant it again |
| `No command changes … here.` | Add `--change "<command>"` to that binding |
| `The policy took … back to …` | Look at the numbers with `wl rollout <slug>`. After you correct it, `wl factory start` |

## Next

- [Follow a launch](launch.md)
- [Learn from a change](../steps/learn.md)

<!-- navigation: npm run docs writes it -->

---

[← Merge with nobody there](merge-alone.md) · [All the pages](../pages.md) · [Keep the factory running →](factory.md)
