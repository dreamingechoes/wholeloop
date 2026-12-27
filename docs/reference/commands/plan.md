<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl plan**

# wl plan

> **In short.** Opens a plan, says whether each criterion can be checked, and records your approval of exactly that
> text.

<!-- generated: usage -->

```text
wl plan start
wl plan check
wl plan review
wl plan reserve
wl plan approve
wl plan publish
```

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

| You want | Run |
| --- | --- |
| To say what should change | `/wl-plan`, in your client |
| To see whether a plan is complete, and what you would approve | `wl plan check` |
| Other readers to look at it before you | `wl plan review` |
| Checks that the builder never sees | `wl plan reserve` |
| To make issues of a large idea | `wl plan publish` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-plan <idea>` | `$wl-plan <idea>` | `@wl-plan <idea>` |

The skill runs these for you, and you only say yes. [Plan a change](../../steps/plan.md) shows a complete one.

## In a terminal

**Open it:**

```text
$ wl plan start clear-dates "Show dates as day, month and year"
Spec: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Guide: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/guide.md (standard)
Branch: feat/clear-dates
Checks: test (node --test --test-reporter=spec)
Success: a feature is a change users notice, so propose a ## Success section saying how to tell
after release whether it worked.
Approvals: spec-and-result
Budget: 10.0k output tokens; check with wl plan check clear-dates
Next: write the spec at that path, ask the person to approve it, then run
wl plan approve clear-dates
```

**Look at it.** While something is missing, it says what:

```text
$ wl plan check short-names
The spec cannot be approved yet:
- Acceptance criterion 2 does not end with a recognised check. End it with — checked by test
  "<name>", — checked by command "<command>", — checked by app command "<command>" or — checked by
  the person, joined by "and" when there are several.
Next: fix each problem in the spec and run wl plan check short-names again.
```

When it is complete, it shows what you would approve:

```text
$ wl plan check clear-dates
The budget of 10.0k output tokens cannot be checked here: no session was recorded with it, and no
client session in this repository covers it.
To approve: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
2. An invoice is easy to read — checked by the person
Reserved checks: 1
Review: criteria 8, scope 10, facts 10.
Next: keep the plan short: read only what the spec needs, then write it.
```

**Approve it:**

```text
$ wl plan approve clear-dates
Approved by the person: clear-dates. Next: build it now with /wl-build clear-dates.
Usually: not enough to compare yet (no builds of normal difficulty with local-model and its default
model, and it takes 5)
```

**Divide a large idea.** It is the same command with another type, and [a step of its own](../../steps/slice.md):

```text
$ wl plan start readable-invoices --type initiative "Everybody understands an invoice"
Initiative: ~/.wholeloop/projects/dates-5b0e7c91d2/work/readable-invoices/initiative.md
Approvals: spec-and-result
Budget: 25.0k output tokens; check with wl plan check readable-invoices
Next: complete the PRD at that path as the initiative guide says, ask the person to approve it, then
run wl plan approve readable-invoices
```

**Keep some checks from the builder**, so that it cannot write the code only for them.
[Reserved checks](../../guides/reserved-checks.md):

```text
$ wl plan reserve clear-dates
Reserved checks of clear-dates: ~/.local/share/wholeloop/runs/clear-dates-4c21d7/reserved
  reserved.md   the rules, with the command that checks each one
Write them there, and run wl plan reserve clear-dates --check.
Whoever builds this change is never told what they are. It only learns the rule that failed.
They are not secret on this machine: a turn that builds can read what you can. In an environment of
its own it cannot, and wl config apply agent-docker sets one up.
```

## Options

<!-- generated: options -->

### wl plan start

Open the spec of a change, or the PRD of an initiative, with what is known about it.

```text
wl plan start <slug> [--type <type>|initiative] [--issue <n>] [--from <problem>|<brief>]
              [--after <slug> [--error <id>]] [--for <goal>] [--lesson <id>] [--in <initiative>]
              [--prd <path>] [--guide <name>] "<idea>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--type <type>\|initiative` | The kind of change, such as fix or feat, or initiative for a PRD. Without it, the one of its origin, or feat. | It is not a feature, or it needs several changes |
| `--issue <n>` | The issue of your tracker that it solves. | The idea is already written in your tracker |
| `--from <problem>\|<brief>` | The framed problem or the brief that it comes from. | You framed it or researched it first |
| `--after <slug>` | The released change that it corrects or continues. | You decided to iterate or to remove something |
| `--error <id>` | The new error, of the ones after that release, that it corrects. | A release brought a new error |
| `--for <goal>` | The goal that it is an attempt at. | It is one more attempt at a number |
| `--lesson <id>` | The lesson of wl lessons that it adopts. | The same mistake keeps coming back |
| `--in <initiative>` | The initiative that it is a slice of. | It is a part of a large idea |
| `--prd <path>` | A Markdown file to start the PRD from. | Somebody already wrote what is wanted |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-start@1`.

### wl plan check

Say what the document still needs, and what it has cost.

```text
wl plan check <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-check@1`.

### wl plan review

Have other readers look for problems in it before you approve it.

```text
wl plan review <slug> [--rounds <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--rounds <n>` | How many reviews it can have in all. Without it, plan-rounds. | It needs one more correction than your setting allows |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-review@1`.

### wl plan reserve

Show, write or decide the checks that whoever builds the change never sees.

```text
wl plan reserve <slug> [--write | --check | --last | --more | --accept "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--write` | Open the file of the reserved checks, to write yours. | You have a case in mind that the plan does not say |
| `--check` | Run them on the code of today, to see that they fail without the change. | You wrote one, and want to see that it can fail |
| `--last` | Show what each one printed the last time. | A reserved check stopped a build |
| `--more` | Let the builder try again after a reserved check stopped it. | The builder can still do it, and deserves another attempt |
| `--accept "<why>"` | Take the change with that check failing, and say why. | The reserved check asks for too much |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-reserve@1`.

### wl plan approve

Approve the document as it is now. Its build can start.

```text
wl plan approve <slug> [--by policy] [--accept "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--by policy` | policy, when a policy that you gave approves plans. Without it, it is you. | Never by hand: it is how a run says that your policy approved it |
| `--accept "<why>"` | Approve it with what its review left open, and say why. | You read what the review left open, and it does not matter |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-approve@1`.

### wl plan publish

Show the milestone and the issues of an approved initiative, or create them.

```text
wl plan publish <initiative> [--create] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--create` | Create them on the code host. Without it, wl only shows them. | You looked at them, and want them there |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-publish@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The document or its review is not good enough yet. | The message says what is missing. Correct the document and look again |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Plan a change](../../steps/plan.md) · [Split a large idea](../../steps/slice.md) ·
[The formats of the documents](../documents.md)

<!-- navigation: npm run docs writes it -->

---

[← wl frame](frame.md) · [All the pages](../../pages.md) · [wl build →](build.md)
