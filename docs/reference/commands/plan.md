<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl plan**

# wl plan

Start, check, review and approve a spec, or publish a PRD.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl plan start](#wl-plan-start)
- [wl plan check](#wl-plan-check)
- [wl plan review](#wl-plan-review)
- [wl plan reserve](#wl-plan-reserve)
- [wl plan approve](#wl-plan-approve)
- [wl plan publish](#wl-plan-publish)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl plan start

Open the spec of a change, or the PRD of an initiative, with what is known about it.

```text
wl plan start <slug> [--type <type>|initiative] [--issue <n>] [--from <problem>|<brief>]
              [--after <slug> [--error <id>]] [--for <goal>] [--lesson <id>] [--in <initiative>]
              [--prd <path>] [--guide <name>] "<idea>" [--json]
```

| Option | What it does |
| --- | --- |
| `--type <type>\|initiative` | The kind of change, such as fix or feat, or initiative for a PRD. Without it, the one of its origin, or feat. |
| `--issue <n>` | The issue of your tracker that it solves. |
| `--from <problem>\|<brief>` | The framed problem or the brief that it comes from. |
| `--after <slug>` | The released change that it corrects or continues. |
| `--error <id>` | The new error, of the ones after that release, that it corrects. |
| `--for <goal>` | The goal that it is an attempt at. |
| `--lesson <id>` | The lesson of wl lessons that it adopts. |
| `--in <initiative>` | The initiative that it is a slice of. |
| `--prd <path>` | A Markdown file to start the PRD from. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-start@1`.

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

## wl plan check

Say what the document still needs, and what it has cost.

```text
wl plan check <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-check@1`.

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

## wl plan review

Have other readers look for problems in it before you approve it.

```text
wl plan review <slug> [--rounds <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does |
| --- | --- |
| `--rounds <n>` | How many reviews it can have in all. Without it, plan-rounds. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-review@1`.

## wl plan reserve

Show, write or decide the checks that whoever builds the change never sees.

```text
wl plan reserve <slug> [--write | --check | --last | --more | --accept "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--write` | Open the file of the reserved checks, to write yours. |
| `--check` | Run them on the code of today, to see that they fail without the change. |
| `--last` | Show what each one printed the last time. |
| `--more` | Let the builder try again after a reserved check stopped it. |
| `--accept "<why>"` | Take the change with that check failing, and say why. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-reserve@1`.

## wl plan approve

Approve the document as it is now. Its build can start.

```text
wl plan approve <slug> [--by policy] [--accept "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--by policy` | policy, when a policy that you gave approves plans. Without it, it is you. |
| `--accept "<why>"` | Approve it with what its review left open, and say why. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-approve@1`.

```text
$ wl plan approve clear-dates
Approved by the person: clear-dates. Next: build it now with /wl-build clear-dates.
Usually: not enough to compare yet (no builds of normal difficulty with local-model and its default
model, and it takes 5)
```

## wl plan publish

Show the milestone and the issues of an approved initiative, or create them.

```text
wl plan publish <initiative> [--create] [--json]
```

| Option | What it does |
| --- | --- |
| `--create` | Create them on the code host. Without it, wl only shows them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-publish@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The document or its review is not good enough yet. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl frame](frame.md) · [All the pages](../../pages.md) · [wl build →](build.md)
