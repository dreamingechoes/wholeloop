<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Work towards a goal**

# Work towards a goal

> **In short.** You agree a number with `wl`, such as *a search answers in less than 200 ms*. Each change that tries it
> is measured, the ones that gain nothing are not committed, and it ends when the number is met or when it is not worth
> more.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Agree the goal](#agree-the-goal)
- [Make an attempt](#make-an-attempt)
- [See how far it is](#see-how-far-it-is)
- [Let the factory make the attempts](#let-the-factory-make-the-attempts)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You know the result and not the way. One change will not be enough, and it is easy to do ten that feel useful and move
nothing.

**Do not use it** when you already know what to build. That is [a plan](../steps/plan.md), and its *Success* says the
number.

You need:

- A number that a command, a tool or a person can read.
  [Where a number comes from](../reference/measures.md#where-a-number-comes-from)
  says how to connect it.
- One or more guardrails: what must not get worse on the way.

## Agree the goal

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-goal A search answers in less than 200 ms` | `$wl-goal A search answers in less than 200 ms` | `@wl-goal A search answers in less than 200 ms` |

It looks for how to read that number, and helps you to choose one that cannot move without the result. The same, in a
terminal:

```text
$ wl goal start faster-search "A search answers in less than 200 ms"
Goal: ~/.wholeloop/projects/dates-5b0e7c91d2/work/faster-search/goal.md
Sections: Goal, Measure, Guardrails, Limits
…
```

Write in that file what you want and when to stop:

```markdown
## Goal
A search answers in less than 200 ms, because people leave when it is slower.

## Measure
- [ ] Searches are fast — checked by metric "search-time" at most 200
Read: on each commit
Smallest gain: 10

## Guardrails
- [ ] Nothing breaks — checked by metric "search-errors" at most 0

## Limits
Attempts: 5
Until: 2027-01-31
```

`Read` says when the number means something. `on each commit` is for what the files decide, such as a size or a
duration. `after each release` is for what people do, such as sign-ups.

```text
$ wl goal check faster-search
search-time: 340 now, read 3 times between 340 and 340. The goal is at most 200.
search-errors: 0 now, and it has to stay at most 0.
A gain of less than 10 does not count. At most 5 attempts, until 2027-01-31.
…
$ wl goal approve faster-search
Agreed: faster-search, from 340 to at most 200, in at most 5 attempts until 2027-01-31.
…
```

Only you agree a goal. If its file or its command changes later, `wl` goes on with what you agreed and says what is
different.

## Make an attempt

```mermaid
flowchart TB
  goal{{You agree a number}} --> plan(Plan one attempt):::think
  plan --> build(Build it):::make
  build --> read[wl reads the number again]
  read -- no gain --> kept[(The history)]
  read -- a gain --> merge{{You merge it}}
  merge --> kept
  kept -- not there yet --> plan
  kept -- met, or a limit --> stop[It ends]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

An attempt is a change with a goal. It starts from what the earlier ones tried:

```sh
wl plan start index-titles --for faster-search "Search in an index of the titles"
```

After its checks pass, `wl` reads the number and the guardrails with the change and without it, on the same machine. A
change that gives less than the smallest gain, or that breaks a guardrail, is not committed. There is one attempt at a
time, so that everybody knows which one moved the number.

An attempt cannot change how it is measured: `wl` protects the files that the command runs. Name any other with
`goal-files`. `wl goal check` lists them.

## See how far it is

```text
$ wl goal
faster-search  search-time: 340. The goal is at most 200. 0 of 5 attempts, until 2027-01-31.
```

`wl goal <slug>` has the history. A goal ends when the number is met, when its attempts or its days are over, or after
two attempts in a row without a gain. You end it with `wl done` when it is enough, or with `wl drop`. After an end
without progress, `wl goal <slug> --continue "<a new idea>"` goes on.

## Let the factory make the attempts

Name the goal in the grant, with how many attempts it can start in seven days:

```sh
wl policy grant --points spec,result --goals faster-search=3
wl factory --watch
```

Each attempt that gains ends in a draft, and the next one waits until you merge it or close it. When you close it, your
last comment is the reason that the next one reads. With an
[integration branch](factory.md#collect-the-work-in-one-branch), each one starts from the one before without waiting for
you.

## Situations that you will meet

**The number moves by itself.** It is noise. `wl` reads it several times and takes the middle one. If it still moves,
make the smallest gain larger than the noise, or measure something calmer.

**The first attempt gains nothing.** That is a result. It stays in the history, and the next one knows that this way was
tried.

**It got there by breaking something else.** Then a guardrail was missing. Add it, agree the goal again, and the
attempts that break it are not committed.

**You are close, and it is enough.** End it with `wl done` and say why. A goal is there to help you, and not to be
obeyed.

## Questions

**Can the number be about people, and not about code?** Yes, with `Read: after each release`. It is slower: each attempt
has to reach people before it says anything.

**Can the model change the number to reach it?** No. Only you agree a goal, and what measures it is protected while an
attempt is built.

| When it says | Do this |
| --- | --- |
| `The goal cannot be agreed yet:` | The list says why: no number, nothing that reads it, or a target that is met already |
| `… has an attempt that is not over: …` | Merge, close or drop that one first |
| `… changed after it was measured.` | Run `wl goal check` again, and agree the numbers of now |
| `… is read on each commit, by its command.` | Leave out `--value`. `wl` reads that number by itself |

**Related:** [`wl goal`](../reference/commands/goal.md) · [The skill](../reference/skills/wl-goal.md) ·
[How a result is measured](../reference/measures.md)

<!-- navigation: npm run docs writes it -->

---

[← See all your work in a page](view.md) · [All the pages](../pages.md) · [Send the proof of a change →](proof.md)
