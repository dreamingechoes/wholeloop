<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Let a policy release**

# Let a policy release

> **In short.** A merged change reaches more people step by step. When a number is bad it goes back by itself, and at
> the end the numbers decide whether it stays.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Give people the change](#give-people-the-change)
- [Decide on its numbers](#decide-on-its-numbers)
- [Keep some of it with a person](#keep-some-of-it-with-a-person)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have a flag, numbers that a program can read, and somebody who opens the dashboard each morning to say *yes, a bit
more*. A rule can say that.

**Do it yourself** when what matters cannot be counted, or when only a few people would notice a problem. Then nobody
would see it on time.

You need:

- [A policy that merges](merge-alone.md), or merging yourself: leave `merge` out and the policy goes on after you.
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

A step lasts `expose-wait` hours at least, or as long as the window of its numbers. After it went back, only you widen
it again. Messages to people are written and never sent.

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
without it. `wl learn <slug> --decision <keep|iterate|remove> --note "<why>"` replaces the decision with yours at any
moment.

## Keep some of it with a person

```sh
wl config set policy-person release,expose --shared
```

## Situations that you will meet

**It stays at 25% and does not go on.** A number is missing, or it is not there yet. `wl rollout <slug>` says which one.
It never goes on because it could not read something.

**It went back at three in the morning.** That is what it is for. Nothing else is taken until you look. Correct it, and
then widen it yourself: after a step back, the policy does not widen again.

**A person moved the flag meanwhile.** `wl` leaves it where it is and tells you. Say whether that number is right.

**The numbers say iterate, and you think that it was bad luck.** `wl learn <slug> --decision keep --note "<why>"` puts
your decision in its place.

## Questions

**Will it write to our customers?** Never. It prepares the messages, and you send them.

**What is the smallest thing that I can give?** `release` alone. It only records the merge once the deployment ended
well.

**Can a model decide that the change helped?** No. It is a rule about numbers. When a number is missing or a person has
to look, it is yours.

| When it says | Do this |
| --- | --- |
| `No command reads … here.` | Bind the flag, then grant it again |
| `No command changes … here.` | Add `--change "<command>"` to that binding |
| `The policy took … back to …` | Look at the numbers with `wl rollout <slug>`. After you correct it, `wl factory start` |

**Related:** [Release a change](../steps/release.md) · [Follow a launch](launch.md) ·
[Learn from a change](../steps/learn.md)

<!-- navigation: npm run docs writes it -->

---

[← Let a policy merge](merge-alone.md) · [All the pages](../pages.md) · [Keep the factory running →](factory.md)
