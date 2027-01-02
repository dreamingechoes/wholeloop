<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl config**

# wl config

> **In short.** Reads and changes the settings: which checks there are, who does each step, and which tools `wl` can
> use.

<!-- generated: usage -->

```text
wl config add-check
wl config set
wl config show
wl config personal
wl config copy-checks
wl config bind
wl config apply
wl config detect
```

**Class:** [provisional](../stability.md)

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
| To see what is set | `wl config show` |
| To change a setting | `wl config set` |
| To say how your project is checked | `wl config add-check` |
| To connect a tracker, a metric, a flag or a message | `wl config detect` and `wl config apply`, or `wl config bind` |
| To take your settings out of the file of the team | `wl config personal` |

A value marked `(flow)` comes from [the flow](../settings/reviews.md#choose-a-flow).
In JSON it has `source: "default"` and `flow: true`. An explicit value in any layer takes its place.
Changing `flow` affects new work. Use `wl flow <slug>` to inspect a change already in progress.

## In your client

Say what you want to be different, and not the name of the setting:

```text
I do not want to be asked twice for each change. Which setting of wl is that?
```

It reads this documentation, tells you the command and what changes with it. The file of the settings is never edited by
hand by a model.

## In a terminal

**What is set.** The rest keeps its default, and `--all` lists it:

```text
$ wl config show
Changed
  approvals  spec  (.wholeloop/config.json)
116 settings keep their default. wl config show --all lists them.

Headless plan: claude with its default model (the default client).
Headless build: claude with its default model (the default client).
Setup for a new worktree: none.
Checks:
  test: node --test --test-reporter=spec
  syntax: node --check dates.js
Bindings:
  metric.questions-about-dates: person · the inbox of support
```

**Change one.** Without anything else, it is only for you and in this repository:

```text
$ wl config set approvals spec
Changed
  approvals  spec  (.wholeloop/config.json)
…
```

**Say how the project is checked:**

```text
$ wl config add-check syntax "node --check dates.js"
Checks in .wholeloop/config.json:
  test: node --test --test-reporter=spec
  syntax: node --check dates.js
wl build start commits this file on its own before the build when it is the only change.
```

**Connect a number that a person reads:**

```text
$ wl config bind metric.questions-about-dates person "the inbox of support"
Changed
  approvals  spec  (.wholeloop/config.json)
116 settings keep their default. wl config show --all lists them.

Headless plan: claude with its default model (the default client).
Headless build: claude with its default model (the default client).
Setup for a new worktree: none.
Checks:
  test: node --test --test-reporter=spec
Bindings:
  metric.questions-about-dates: person · the inbox of support
```

To go back, set the value of before. `wl config show --all` has the one of each setting, and
[the settings](../settings.md) say which one it has at the start.

## Options

<!-- generated: options -->

### wl config add-check

Declare a check of the repository, with the command that runs it.

```text
wl config add-check <name> "<command>" [--replace] [--shared] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--replace` | Change the command of a check that already exists. | The command of that check changed |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. | It is for the whole team |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config set

Change a setting. wl config show --all has their names.

```text
wl config set <setting> <value> [--user | --shared] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<setting>` | Its name, such as approvals. An angle or a source has its own: review.security.model. | Always |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. | You want the same in all your projects |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. | It is for the whole team |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config show

Show what was changed and which file changes it.

```text
wl config show [--all] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--all` | All the settings, also the ones that keep their default. | You are looking for a setting, and do not know its name |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config personal

Keep as yours the shared settings that nobody committed.

```text
wl config personal [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config copy-checks

Bring to a build the checks that were declared after it started.

```text
wl config copy-checks [--for <slug>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--for <slug>` | The build that needs them. Without it, the one of this folder. | You are not in the folder of that build |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config bind

Say where wl reads or sends something, such as a metric or the tasks.

```text
wl config bind <point> <channel> ["<source>"] [--args '<json>'] [--value '<path|re:pattern>']
               [--fields '<json>'] [--change "<template>"] [--about "<what for>"] [--repeatable]
               [--user | --shared] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<point>` | What it is for, such as metric.signups, flag.new-search or tasks.queue. | Always |
| `<channel>` | command, tool, repository-skill, person or none. | Always: it says who answers |
| `--args '<json>'` | What to send to the tool, as JSON. | The tool of your client needs them |
| `--value '<path\|re:pattern>'` | Where the answer has the value: a path in its JSON, or re: and a pattern. | The command prints more than the number |
| `--fields '<json>'` | How the tool calls each field that wl needs, as JSON. | The tool has other names for the same |
| `--change "<template>"` | The text that wl prepares to change a flag, for you to run. | You want `wl` to write the change of the flag for you |
| `--about "<what for>"` | What a source of research knows, for whoever chooses where to look. | The model has to choose between several sources |
| `--repeatable` | The command can run again without doing things twice, so wl can retry it. | You know that running it twice does nothing twice |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. | You want the same in all your projects |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. | It is for the whole team |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config@1`.

### wl config apply

Bind everything that a tool needs at once, with a recipe.

```text
wl config apply <recipe> [--value <name>=<text>]... [--user | --shared] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<recipe>` | Its name, one of the ones that wl config detect lists. | Always |
| `--value <name>=<text>` | What the recipe asks for, such as a project or a label. Once for each. | The recipe asks for something of yours |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. | You want the same in all your projects |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. | It is for the whole team |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config-apply@1`.

### wl config detect

Say which recipes fit what this repository already uses.

```text
wl config detect [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/config-detect@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [All the settings](../settings.md) · [Connect a tool](../../extending/recipe.md) ·
[Prepare any stack](../../extending/project-tools.md)

<!-- navigation: npm run docs writes it -->

---

[← wl signals](signals.md) · [All the pages](../../pages.md) · [wl flow →](flow.md)
