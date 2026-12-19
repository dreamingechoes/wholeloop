# Extending wholeloop

The recipe catalog, client interface and repository integration points let a team add its own
tools and steps without editing the CLI. The three examples below use disposable project
files and the person's own settings.

## A metrics recipe

Create `.wholeloop/recipes/example-metrics/recipe.json` in the repository. This example
assumes a fictional `example-metrics count` command that prints a signup count on its last line.

```json
{
  "bindings": {
    "metric.signups": {
      "channel": "command",
      "source": "example-metrics count"
    }
  },
  "detect": {
    "cli": ["example-metrics"]
  }
}
```

With the reader on PATH, run:

```sh
wl config detect
wl config apply example-metrics
wl config show
```

Detection reports the recipe's source and suggests it when its point is unbound. Applying
records the binding, so a Measurement row naming `metric.signups` uses that reader. Other
indicators can name configured MCP servers or dependencies in `package.json`, `Gemfile`,
`pyproject.toml` and `go.mod`.

For a personal recipe, put the same file at `recipes/example-metrics/recipe.json` under the
per-user wholeloop store (whose location `wl doctor` prints). The repository recipe wins over
the personal recipe, which wins over the bundled one. Repositories using the earlier
`recipes/<name>/recipe.json` location can keep those files as a fallback to `.wholeloop/recipes`.
Each candidate is checked against
[recipe@1](../schemas/recipe@1.json) and the binding rules. Invalid candidates are reported and
ignored, and the next valid source can supply the recipe. A recipe only records declarations
after a person chooses its apply command.

## A client module

A client module is executable code. Save the following example as `example-client.mjs` in a
directory you control. The default export implements the
[adapter interface](../src/install/adapter.ts). This minimal example describes a fictional
client with a rule file, skill locations and session variable. A real adapter implements
its client's invocation, headless arguments and output trace. Optional record readers
enable observed session costs and client-tool results.

```js
import { join } from 'node:path'

const directory = (scope, context) =>
  join(scope === 'user' ? context.home : context.root, '.example-client')

export default {
  id: 'example-client',
  label: 'Example Client',
  headless: {
    start: ({ prompt, session, model }) => ({
      args: ['run', ...(session ? ['--session', session] : []),
        ...(model ? ['--model', model] : []), prompt],
    }),
    trace: () => ({ commands: [] }),
  },
  invoke: (skill, args) => `/${skill} ${args}`,
  skillsDir: (scope, context) => join(directory(scope, context), 'skills'),
  settingsFile: (scope, context) => join(directory(scope, context), 'settings.json'),
  rule: 'wl *',
  ruleSnippet: '{"allow":["wl *"]}',
  hasRule: (text) => {
    try {
      return JSON.parse(text).allow?.includes('wl *') === true
    } catch {
      return false
    }
  },
  guidanceFiles: [],
  session: (env) => env.EXAMPLE_CLIENT_SESSION_ID || null,
  environment: {
    sessionVariables: ['EXAMPLE_CLIENT_SESSION_ID'],
    configVariables: [],
  },
  processNames: ['example-client'],
}
```

Declare the module personally, using its absolute path (or a path relative to the current
directory). The command writes the absolute path to the per-user settings. It cannot replace
a bundled client id.

```sh
wl config set client.example-client /path/to/example-client.mjs
wl install example-client --scope project
```

Put the following rule in the repository's `.example-client/settings.json` as printed by
installation.

```json
{"allow":["wl *"]}
```

Now run `wl doctor example-client`. It reports the module's source and the required fields,
install paths, rule recognition and session detection checks alongside the usual installation
findings. These conformance checks need no client binary. A module that fails a required check
is excluded from the registry. Repository configuration cannot declare client modules, because
opening a clone must never load its code as an adapter.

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

Omit `--user` to share the binding in the repository. For a change whose approved Launch section names the `readers` audience, release or rollout
prints the skill, its artifact path and the command to record it. For example, for
`improve-titles` without a rollout:

```sh
wl prepare improve-titles comms.readers
```

Read the named skill, save its draft at the printed path, then repeat the command. Wholeloop
checks the binding, locates the skill in the repository, reads the nonempty draft and records
its hash and snapshot. The evidence label is **prepared by repository skill**. A changed
draft needs another record, and delivery remains the person's step.
