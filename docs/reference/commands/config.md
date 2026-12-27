<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl config**

# wl config

Declare the checks and set the preferences for this repository.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl config add-check](#wl-config-add-check)
- [wl config set](#wl-config-set)
- [wl config show](#wl-config-show)
- [wl config personal](#wl-config-personal)
- [wl config copy-checks](#wl-config-copy-checks)
- [wl config bind](#wl-config-bind)
- [wl config apply](#wl-config-apply)
- [wl config detect](#wl-config-detect)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl config add-check

Declare a check of the repository, with the command that runs it.

```text
wl config add-check <name> "<command>" [--replace] [--shared] [--json]
```

| Option | What it does |
| --- | --- |
| `--replace` | Change the command of a check that already exists. |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

```text
$ wl config add-check syntax "node --check dates.js"
Checks in .wholeloop/config.json:
  test: node --test --test-reporter=spec
  syntax: node --check dates.js
wl build start commits this file on its own before the build when it is the only change.
```

## wl config set

Change a setting. wl config show --all has their names.

```text
wl config set <setting> <value> [--user | --shared] [--json]
```

| Option | What it does |
| --- | --- |
| `<setting>` | Its name, such as approvals. An angle or a source has its own: review.security.model. |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

```text
$ wl config set approvals spec
Changed
  approvals  spec  (.wholeloop/config.json)
104 settings keep their default. wl config show --all lists them.

Headless plan: claude with its default model (the default client).
Headless build: claude with its default model (the default client).
Setup for a new worktree: none.
Checks:
  test: node --test --test-reporter=spec
Bindings:
  metric.questions-about-dates: person · the inbox of support
```

## wl config show

Show what was changed and which file changes it.

```text
wl config show [--all] [--json]
```

| Option | What it does |
| --- | --- |
| `--all` | All the settings, also the ones that keep their default. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

```text
$ wl config show
Changed
  approvals  spec  (.wholeloop/config.json)
104 settings keep their default. wl config show --all lists them.

Headless plan: claude with its default model (the default client).
Headless build: claude with its default model (the default client).
Setup for a new worktree: none.
Checks:
  test: node --test --test-reporter=spec
  syntax: node --check dates.js
Bindings:
  metric.questions-about-dates: person · the inbox of support
```

## wl config personal

Keep as yours the shared settings that nobody committed.

```text
wl config personal [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

## wl config copy-checks

Bring to a build the checks that were declared after it started.

```text
wl config copy-checks [--for <slug>] [--json]
```

| Option | What it does |
| --- | --- |
| `--for <slug>` | The build that needs them. Without it, the one of this folder. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

## wl config bind

Say where wl reads or sends something, such as a metric or the tasks.

```text
wl config bind <point> <channel> ["<source>"] [--args '<json>'] [--value '<path|re:pattern>']
               [--fields '<json>'] [--change "<template>"] [--about "<what for>"] [--repeatable]
               [--user | --shared] [--json]
```

| Option | What it does |
| --- | --- |
| `<point>` | What it is for, such as metric.signups, flag.new-search or tasks.queue. |
| `<channel>` | command, tool, repository-skill, person or none. |
| `--args '<json>'` | What to send to the tool, as JSON. |
| `--value '<path\|re:pattern>'` | Where the answer has the value: a path in its JSON, or re: and a pattern. |
| `--fields '<json>'` | How the tool calls each field that wl needs, as JSON. |
| `--change "<template>"` | The text that wl prepares to change a flag, for you to run. |
| `--about "<what for>"` | What a source of research knows, for whoever chooses where to look. |
| `--repeatable` | The command can run again without doing things twice, so wl can retry it. |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config@1`.

```text
$ wl config bind metric.questions-about-dates person "the inbox of support"
Changed
  approvals  spec  (.wholeloop/config.json)
104 settings keep their default. wl config show --all lists them.

Headless plan: claude with its default model (the default client).
Headless build: claude with its default model (the default client).
Setup for a new worktree: none.
Checks:
  test: node --test --test-reporter=spec
Bindings:
  metric.questions-about-dates: person · the inbox of support
```

## wl config apply

Bind everything that a tool needs at once, with a recipe.

```text
wl config apply <recipe> [--value <name>=<text>]... [--user | --shared] [--json]
```

| Option | What it does |
| --- | --- |
| `<recipe>` | Its name, one of the ones that wl config detect lists. |
| `--value <name>=<text>` | What the recipe asks for, such as a project or a label. Once for each. |
| `--user` | For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it. |
| `--shared` | For everyone who works here, once .wholeloop/config.json is committed. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config-apply@1`.

## wl config detect

Say which recipes fit what this repository already uses.

```text
wl config detect [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/config-detect@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl signals](signals.md) · [All the pages](../../pages.md) · [wl guides →](guides.md)
