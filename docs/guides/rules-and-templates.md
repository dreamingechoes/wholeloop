<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Rules and templates**

# Rules and templates

You will have every change follow the rules that your repository already has, and look the way your team wants.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [See which rules it found](#see-which-rules-it-found)
- [Say something that `wl` understands](#say-something-that-wl-understands)
- [Use your own templates](#use-your-own-templates)
- [What the pull request says](#what-the-pull-request-says)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

Nothing. `wl` reads what is there: guidance for agents, contribution guides, templates, hooks, owners and skills.

## See which rules it found

```text
$ wl rules
guidance: AGENTS.md
guidance: .wholeloop/config.json · settings
```

`wl rules --step build --for <slug>` says which ones apply to one step of one change. The model reads them before it works,
and your hooks always run.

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

You can add sections, change their order and explain each one in an HTML comment. Keep the ones that `wl` reads, with their
names: [the formats of the documents](../reference/documents.md) lists them. Every section that you add needs an answer, or
`N/A — <reason>`, before the plan is approved.

Work that has started keeps the template that it started with.

## What the pull request says

It begins with what the build wrote for the reviewer: the problem, what changes, how to try it and what was rejected. Then
come the criteria with their evidence, the checks and the review, each one in the section of your template that asks for it.
`wl pr <slug> --update` writes it again and keeps what you edited.

## What can go wrong

| Message | What to do |
| --- | --- |
| `… is set by ….` | A file of the repository decides it. Change the rule there |
| `There are uncommitted settings in ….` | Decide with `wl build start <slug> --settings commit`, `use` or `leave` |
| `The commit-msg hook rejected the message, so nothing was committed.` | Read what the hook says, and commit with another message |

`wl doctor` names a template that cannot be used.

## Next

- [Write a guide](../extending/guide.md), for how your team builds

<!-- navigation: npm run docs writes it -->

---

[← Checks that the builder does not see](reserved-checks.md) · [All the pages](../pages.md) · [Commands →](../reference/commands.md)
