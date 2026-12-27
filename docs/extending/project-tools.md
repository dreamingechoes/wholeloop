<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Connect the tools of a project**

# Connect the tools of a project

> **In short.** `wl` has no service built in. For each thing that it needs from outside, such as a number or a message,
> you say who gives it: a command, a tool of your client, a skill of your repository or a person.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Connecting project tools](#connecting-project-tools)
- [A step prepared by a repository skill](#a-step-prepared-by-a-repository-skill)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

A step says that something is *declared by a person*, and you know a program that has the same answer. Or your team
already has a way to prepare a document, and you want `wl` to use it.

You can start without any of this. What is not connected is asked to you.

## Connecting project tools

Run `wl config detect` to see recipes that match configured MCP servers, installed commands or
dependencies in the project's package, Ruby, Python and Go manifests. `wl doctor` says
how many fit, and `wl doctor --all` ends with the same suggestions for unbound points. Review the recipe, then run its
apply command.

```sh
wl config apply http-page-weight
wl config show
```

Applying a recipe records the sources in your settings for the repository, or in `.wholeloop/config.json` with
`--shared`, and lists what it added or kept. Add `--user` to write the per-user layer. Both forms keep existing bindings
at their destination and keep repository choices. Use `wl config bind <point> <channel> "<source>" --user` to change an
effective binding for yourself. `wl config show` lists the effective points.

| Point | What its source needs |
| --- | --- |
| `metric.<name>` | A command or client tool that reads a number with an optional unit, or where the person reads it |
| `flag.<name>` | A reader for exposure and, when available, the team's way to prepare a change |
| `comms.<audience>` | Where the team prepares a message for that audience |
| `prd.import`, `prd.publish` | Where a document is read or prepared for publication |
| `tasks.track` | Where [slices are created](tracker.md#publish-slices-to-another-tracker) and followed |
| `board.publish` | Where [the board of a launch](board.md#your-command) is created |
| `errors.read` | Where [the errors after a release](errors-and-signals.md#read-new-errors) are read |
| `research.<name>` | A tool, a command or a person that [a research can ask](research-source.md#bind-it), and what it is for |
| `signals.<name>` | A command that prints [what goes wrong](errors-and-signals.md#write-a-source-of-signals), or where a person looks for it |
| `maintenance.<name>` | A command that prints [proposals of maintenance](routine.md#the-file) |
| `notify.person` | A command that tells the person about a [parked run](notifications.md#your-command) |

A `command` names a read command, `person` names its source or handoff, `client-tool` names a
tool, `repository-skill` names a repository skill, and `none` skips the point. Applying a
binding stores the declaration. Each step uses the channels it can verify.

The shipped examples read a page size with `curl` and `WHOLELOOP_PAGE_URL`, a seven-day
PostHog signup count with `POSTHOG_HOST` and `POSTHOG_PROJECT_ID`, and the `checkout` flag's
percentage of actors through Flipper in a Rails app using a `re:` selector. The analytics command reads
`POSTHOG_API_KEY` from its environment. Keep credential values in the existing login, keyring
or environment. Recipe files contain command and tool names, with environment references when
needed.

To add a recipe, put `recipe.json` under `.wholeloop/recipes/<name>/` in the repository or
`recipes/<name>/` in the per-user store. Repository recipes win over personal recipes, which
win over the bundle. Existing repository-level `recipes/<name>/recipe.json` files remain a fallback
within the repository layer. `wl config detect` and `wl doctor` report the source and reject invalid
recipes. [Write a recipe](recipe.md) has a complete one.

A recipe names under `variables` each variable of the environment that its commands read, and says what
it is. `wl setup` names the ones that are missing, and never shows or keeps a value.

A recipe can ask for values, such as the name of a milestone. Name each one under `values` with what it
is, and use it in a source as `{{milestone}}`, outside of any quotes. `wl config apply <recipe> --value
milestone="Version 2"` gives it to the command as one quoted word.

Register a trusted client module personally with `wl config set client.<id> <path>`.
Client modules are executable and belong only in the per-user settings. A cloned repository
cannot declare one. `wl doctor <id>` reports the module's conformance checks before it is used.
The [adapter interface](../../adapters/README.md) describes the fields.

## A step prepared by a repository skill

A repository skill can take a point whose channel supports preparation. For example, put
this skill at `.agents/skills/reader-notes/SKILL.md` in the repository, using the repository
skill location your client recognises.

```md
---
name: reader-notes
description: Prepare the weekly reader update for an approved change.
---

Prepare a short draft from the approved Goal and launch message.
State the change and its expected benefit for readers.
Save the draft to the path printed by wl. Leave delivery to the person.
```

Bind the point to the skill:

```sh
wl config bind comms.readers repository-skill reader-notes --user
```

Omit `--user` to share the binding in the repository. For a change whose approved Launch section names the `readers`
audience, release or rollout prints the skill, its artifact path and the command to record it. For example, for
`improve-titles` without a rollout:

```sh
wl prepare improve-titles comms.readers
```

Read the named skill, save its draft at the printed path, then repeat the command. Wholeloop
checks the binding, locates the skill in the repository, reads the nonempty draft and records
its hash and snapshot. The evidence label is **prepared by repository skill**. A changed
draft needs another record, and delivery remains the person's step.

## Situations that you will meet

**No recipe fits.** `wl config bind` takes any command that prints the answer. It can be a line of three words or a
script in your language.

**It is connected for the team, and you use another tool.** Bind yours with `--user`. It is used only for you.

**A command stopped working.** The step that needs it says so and asks you meanwhile. Run the same command by hand, in
the folder of the repository, to see what it answers.

## Questions

**Where do I put the key?** In the environment, or where your system keeps passwords. Never in the command, because the
settings of a team are in the repository.

**Can a model change what is connected?** Not in a turn that `wl` starts. And when a command changes, a policy that used
it has to be given again.

**Related:** [Write a recipe](recipe.md) · [Connect metrics and flags](metrics-and-flags.md) ·
[`wl config`](../reference/commands/config.md)

<!-- navigation: npm run docs writes it -->

---

[← Write a recipe](recipe.md) · [All the pages](../pages.md) · [Connect a tracker →](tracker.md)
