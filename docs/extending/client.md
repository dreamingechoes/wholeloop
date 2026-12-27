<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Add a client**

# Add a client

> **In short.** A client is the program where you talk to a model. One file tells `wl` how to call it, where its skills
> go and how to read its sessions.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Walk through the Claude Code adapter](#walk-through-the-claude-code-adapter)
- [A client module](#a-client-module)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You use a client that is not Claude Code, Codex or OpenCode, and it can load skills and run a command.

You need to write some JavaScript. If you only want another *model*, you do not need this:
[choose it in the client that you have](../guides/models.md).

## Walk through the Claude Code adapter

The [Claude Code adapter](../../adapters/claude/adapter.ts) implements the client interface.
Follow its code in this order:

1. `invoke` builds the skill invocation from its name and arguments. `skillsDir` and `settingsFile`
   use the supplied scope and context to locate user or project skills and permission settings.
   The adapter's `rule`, `ruleSnippet` and `hasRule` describe and recognise the plain `wl` command rule.
2. The [headless module](../../adapters/claude/headless.ts) builds the arguments of a [turn](../glossary.md#t-to-z) without a conversation and reads
   the client's stream for its session id, commands and refusals. The core controls the permitted
   paths and the policy's step.
3. The [session reader](../../adapters/claude/sessions.ts) interprets the native [session](../glossary.md#q-to-s)
   records as common
   entries. Cost and the person's recorded answers use that interface.
4. [The registry](../../adapters/index.ts) supplies the bundled adapters to the core. The
   [conformance suite](../../test/adapters/conformance.test.ts) exercises installation, rules, sessions
   and native headless traces against disposable fixtures. See the [adapter guide](../../adapters/README.md)
   for the full contribution workflow.

## A client module

A client module is executable code. Save the following example as `example-client.mjs` in a directory you control. The
default export implements the [adapter interface](../../src/install/adapter.ts). This minimal example describes a
fictional client with a rule file, skill locations and session variable. A real adapter implements its client's
invocation, headless arguments and output trace. Optional record readers enable observed session costs and client-tool
results.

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
    signInVariables: ['EXAMPLE_CLIENT_API_KEY'],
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

## Situations that you will meet

**The skills work, and `wl run` does not.** Then `headless` is missing or wrong: it says how to start your client
without a conversation.

**The cost is always unknown.** Your client does not write its tokens, or the module does not read them. Everything else
works without it.

## Questions

**Can a project bring its own?** No. A client module is a program that runs with your permissions, so only you can
choose it.

**Can it come with `wl`?** Yes, and then everybody has it. [Add a client to the repository](../../adapters/README.md)
says how.

**Related:** [Interface reference](../reference/interfaces.md) · [`wl doctor`](../reference/commands/doctor.md)

<!-- navigation: npm run docs writes it -->

---

[← Run in another environment](environments.md) · [All the pages](../pages.md) · [Add a code host →](code-host.md)
