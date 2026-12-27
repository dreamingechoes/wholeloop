<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Rules and templates**

# Rules and templates

> **In short.** `wl` follows the rules and the templates that your repository already has. You can see which ones it
> found, add a line that it understands and use your own documents.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [See which rules it found](#see-which-rules-it-found)
- [Say something that `wl` understands](#say-something-that-wl-understands)
- [Use your own templates](#use-your-own-templates)
- [What the pull request says](#what-the-pull-request-says)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

Your team has a way to do things, and a change that ignores it is a change that somebody has to correct.

Nothing. `wl` reads what is there: guidance for agents, contribution guides, templates, hooks, owners and skills.

## See which rules it found

```text
$ wl rules
guidance: AGENTS.md
guidance: .wholeloop/config.json · settings
```

`wl rules --step build --for <slug>` says which ones apply to one step of one change. The model reads them before it
works, and your hooks always run.

When two of them disagree, this is the order:

1. **Guarantees.** Only what passed is committed, and what is yours to decide stays yours.
2. **The rules of the repository.** First the file of the client, then the shared guidance, then the contribution guide.
3. **Settings.** The ones of the team, then yours for this repository, then yours for all of them.
4. **The defaults of `wl`.**

## Say something that `wl` understands

Write these lines in your guidance or in `CONTRIBUTING.md`:

| Line | What it does |
| --- | --- |
| `` Branch pattern: `team/{slug}` `` | Names the branches |
| `` Approvals: `spec-and-result` `` | A person approves the spec and the result, whatever the settings say |
| `` Commit cadence: `small` `` | Several small commits, or `single` for one |
| ``Policy forbidden paths: `infra/` `` | No policy changes those files |

Anything else is text for the model. `wl lessons` proposes [what to add](lessons.md), and where.

## Use your own templates

```sh
wl config set spec-template docs/templates/spec.md --shared
wl config set pr-template ~/templates/pull-request.md --user
```

| Setting | For |
| --- | --- |
| `spec-template` | A spec |
| `prd-template` | The PRD of an initiative |
| `issue-template` | The issue of a published slice |
| `signal-template` | The task of a signal |
| `pr-template` | A pull request. Without it, `wl` uses the file that your code host reads |

Start from the one in force:

```text
$ wl template spec --default
# <A short title>

## Goal
<One or two sentences: what changes for the user or the code.>
…
```

You can add sections, change their order and explain each one in an HTML comment. Keep the ones that `wl` reads, with
their names: [the formats of the documents](../reference/documents.md) lists them. Every section that you add needs an
answer, or `N/A — <reason>`, before the plan is approved.

Work that has started keeps the template that it started with.

## What the pull request says

It begins with what the build wrote for the reviewer: the problem, what changes, how to try it and what was rejected.
Then come the criteria with their evidence, the checks and the review, each one in the section of your template that
asks for it. `wl pr <slug> --update` writes it again and keeps what you edited.

## Situations that you will meet

**It does not follow a rule that is written.** Run `wl rules --step build` and look for the file. If it is not there, it
is in a place that nobody reads: move the rule to the guidance of the repository. If it is there, it may be one sentence
among two hundred.

**You have no rules written.** You do not need them to start. When you correct the same thing twice, write that one.

**Your template asks for a section that this change does not need.** Write `N/A` and why. It is an answer, and the plan
is complete.

**Each person of the team has another way.** What is shared goes in the repository, with `--shared`. What is only yours
goes with `--user`, and never changes what the team asks for.

## Questions

**Which file should I use for the rules?** The one that you already have, such as `AGENTS.md`. `wl` reads the usual
ones.

**Are my commit hooks run?** Always. `wl` never goes around one.

| When it says | Do this |
| --- | --- |
| `… is set by ….` | A file of the repository decides it. Change the rule there |
| `There are uncommitted settings in ….` | Decide with `wl build start <slug> --settings commit`, `use` or `leave` |
| `The commit-msg hook rejected the message, so nothing was committed.` | Read what the hook says, and commit with another message |

`wl doctor` names a template that cannot be used.

**Related:** [Learn from what repeats](lessons.md) · [The formats of the documents](../reference/documents.md) ·
[`wl rules`](../reference/commands/rules.md) · [`wl template`](../reference/commands/template.md)

<!-- navigation: npm run docs writes it -->

---

[← Checks that the builder does not see](reserved-checks.md) · [All the pages](../pages.md) · [Commands →](../reference/commands.md)
