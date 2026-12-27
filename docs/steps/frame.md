<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Frame a problem**

# Frame a problem

> **In short.** You say what goes wrong. The model writes it on one page, with its evidence and how you will know that
> it is solved, and you decide: go ahead, wait or leave it.

**Define:** [Research](research.md) · **Frame** · [Plan](plan.md) · [Slice](slice.md) &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

<!-- contents: npm run docs writes them -->
## Table of contents

- [Why this step exists](#why-this-step-exists)
- [Do it](#do-it)
- [What it leaves](#what-it-leaves)
- [Situations that you will meet](#situations-that-you-will-meet)
- [From a terminal](#from-a-terminal)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
<!-- end of the contents -->

## Why this step exists

Most requests arrive as solutions: *add a button*, *make it faster*. Behind each one there is somebody with a problem,
and sometimes the button does not solve it. When nobody writes the problem down, the first time that people disagree
about it is in the review.

It takes a few minutes, and the best result is often *no*. A thing that is not built costs nothing to maintain.

**Use it** when somebody asks for a solution and nobody has said what is wrong, for whom, or how much it matters. **Do
not use it** for a small correction that everybody understands: [plan it](plan.md) directly.

## Do it

### 1. Say what goes wrong

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-frame <the problem>` | `$wl-frame <the problem>` | `@wl-frame <the problem>` |

Say the problem and not the solution, with whatever shows that it is real:

```text
/wl-frame People read 2026-12-07 on an invoice as the 12th of July and write to support. Support answered it nine times in November, says the inbox of support.
```

If you have a [research](research.md), start from it: `/wl-frame --from date-formats`. Its facts come with their
sources.

### 2. Answer what is missing

| It can ask | Why it matters |
| --- | --- |
| Who feels it, and who decides? | They are often two people, and only one of them is here |
| How would you notice that it is gone? | Without it, nobody can say later whether the change helped |

### 3. Read the page

This is what Claude Code answered in a real session. We cut some lines, and a model does not say it twice in the same
way:

> **Unknowns:**
> - Did a misreading ever cause more than a support reply, such as a late or wrong payment?
> - Is November typical?
>
> **Success measure:** support requests about misread invoice dates go from nine in November to none in a full month
> after release.
>
> **I recommend go.** **Do you choose go, hold or drop, and why?** I'll record your reason with the decision.

Look at **the evidence** before the recommendation. One fact with a number is worth more than three opinions.

### 4. Decide, and say why

| You answer | What happens |
| --- | --- |
| *Go. Support answers this every week* | It is recorded with your reason, and the [plan](plan.md) starts in the same conversation |
| *Hold. I want to know first whether November is typical* | It waits with your reason. `wl status` shows it, and you can decide again |
| *Drop. The new calendar solves it* | It ends here, and your reason stays for whoever asks again |

After the *go* of that session, Claude Code went on like this:

> I recorded your go and started the plan, `unambiguous-invoice-dates` (a fix). Before I write the spec, I need two
> answers from you: […]

The reason is one line, and it is the part that you will want in six months.

## What it leaves

A page, `problem.md`, that you can also edit yourself:

```markdown
# People misread the date of an invoice

## Problem
Whoever receives an invoice reads the day as the month, and writes to support.

## Owner
The team of invoices decides. The customers feel it.

## Evidence
- Support answered it nine times in November. Source: the inbox of support.

## Unknowns
Whether November is a normal month.

## Success measure
No question about a misread date in a full month.
```

- **Problem** has no solution in it. That is what the plan is for.
- **Evidence** needs a source in each line. `wl` refuses the decision without it.
- **Unknowns** are what could change your mind.
- **Success measure** goes to the plan, and [Learn](learn.md) looks at it when people have the change.

## Situations that you will meet

**You already have the solution in your head.** Write it as the problem that it solves. If you cannot, that is worth
knowing now.

**There is no evidence.** Say so. *Hold* until somebody looks for it, or [research it](research.md). You can still
decide *go*, with the doubt written down.

**You want to hear the other side.** Ask for the best case against your decision before you take it. Another reader, who
did not see the conversation, writes it:
[Hear the other side first](../reference/decisions.md#hear-the-other-side-first).

**Somebody else will build it.** Decide *go* and leave it there. When they are done, or have taken it, `wl done` closes
it.

**It came back.** Frame it again with another name. The first one keeps what was decided and why.

## From a terminal

The skill does all of this for you. You need it when you write the page by hand:

```text
$ wl frame start unreadable-dates "People do not understand our dates"
Problem: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/problem.md
Sections: Problem, Owner, Evidence, Unknowns, Success measure
…
```

Write the page in that file, and decide:

```text
$ wl frame decide unreadable-dates go --note "Support answers this every week"
Go ahead with unreadable-dates: Support answers this every week
Next: plan it now with /wl-plan --from unreadable-dates <idea>, in this turn, up to its approval.
```

[All the options of `wl frame`](../reference/commands/frame.md).

## Make it yours

| You want | Do this |
| --- | --- |
| The case against a decision, before you take it | `wl frame decide <name> --against go` |
| That it asks for that case by itself | `wl config set decision-against on --user` |
| To stop after the decision, without a plan | `wl config set chain off` |

[All the settings of plans](../reference/settings/plans.md).

## Questions

**Can the model decide?** No. It can recommend, and only your own words are recorded as the decision. A
[policy](../guides/policy.md) does not change that.

**Do I need it before each plan?** No. A plan works without it. Use it when the question is *whether*, and not *how*.

**Where do I see what I decided?** `wl status <name>`, and [the page with all your work](../guides/follow-the-work.md).

| When it says | Do this |
| --- | --- |
| `The problem cannot be decided yet:` | The list says what is missing. An evidence needs its place after `Source:` |
| `The problem at … is not written yet.` | Write it in that file, or ask the skill to do it |
| `… is on hold: …` | You tried to plan a problem that waits. Decide `go` first |
| `… was dropped: …` | Frame it again with another name if something changed |

<!-- navigation: npm run docs writes it -->

---

[← Research a question](research.md) · [All the pages](../pages.md) · [Plan a change →](plan.md)
