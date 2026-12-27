<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Add a source of research**

# Add a source of research

> **In short.** A research can also ask your documents, your numbers or a person. You say once where it is and what it
> knows, and `wl-discover` uses it when the question needs it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Bind it](#bind-it)
- [A tool in a turn that `wl` starts](#a-tool-in-a-turn-that-wl-starts)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

The answer to *why did we do it like this?* is in a document that no research finds, because it only looks in the
repository and on the web.

## Bind it

A [research](../steps/research.md#do-it) reads the repository and the web. Bind any other place
where answers are, once, with what it is for:

```sh
wl config bind research.decisions tool documents.search --about "Product decisions and meeting notes"
wl config bind research.support person "Ask the support team" --about "What customers complain about"
wl config bind research.usage command "node bin/usage.mjs" --about "Weekly use of each feature"
```

Confluence and Notion have [a recipe](recipe.md#every-part-of-the-work).

`--about` is what the agent reads to choose where to look, so say what the place knows. Add `--user`
for a place that only you use. The agent writes each query, so the binding takes no arguments.

- **A tool** is called by the client, with its own sign-in and permissions.
- **A person** is asked by the agent, as one of its questions.
- **A command** is run by `wl`, which puts the query in `WHOLELOOP_RESEARCH_QUERY`. The query never
  becomes part of the command, so nothing in it can run.

This command answers from a file that a report writes each week:

```js
#!/usr/bin/env node
// Prints the features whose name matches the query, with how many people used them this week.
import { readFileSync } from 'node:fs'

const words = (process.env.WHOLELOOP_RESEARCH_QUERY ?? '').toLowerCase().split(/\W+/).filter(Boolean)
const { week, features } = JSON.parse(readFileSync('reports/usage.json', 'utf8'))
const found = features.filter(({ name }) => words.some((word) => name.toLowerCase().includes(word)))
console.log(`Week of ${week}`)
for (const { name, people } of found) console.log(`${name}: ${people} people`)
if (!found.length) console.log('No feature has a name like that.')
```

Print only what helps to answer, because the research pays for every line that it reads. `wl` keeps the
first 20,000 characters and records none of them. When the command fails, it only says how it ended,
since the output can hold what the place answered. A failure never stops the research: it goes to
Unknowns.

## A tool in a turn that `wl` starts

Your own session reaches every tool that you connected. A turn that `wl` starts gets none of them, or exactly the one
that you bound:

```console
$ wl doctor opencode
✓ tool documents.search  a turn of wl can use its server, and no other tool.
✗ tool numbers.query     numbers asks somebody to sign in, and nobody can in a turn of wl. Sign in once in OpenCode, then try again.
```

- **The connection stays with the client.** `wl` names a server that you already configured. It never reads, copies or
  stores a key, and it changes no file of the client.
- **Everything else is refused**, also another tool of the same server and one that your own settings allow.
- **It is asked first.** Before a turn, the client starts its connections and says how they are, without calling a
  model.
  `wl` tells apart a server that is not declared, one that fails, one that asks somebody to sign in and a tool that the
  server does not have.

| Client | How a turn is limited | What cannot be reached |
| --- | --- | --- |
| Claude Code | It gets the file that declares the server, one allowed tool and none of your settings | Connectors of your account, and servers declared for one project only outside `.mcp.json` |
| Codex | The server offers one tool, and every other server, app and plugin is off | Servers with a dot in the name of any of them, and the ones of an app or a plugin |
| OpenCode | Everything is denied except that tool | Nothing more. It does not list its tools, so a wrong name shows in the turn |

`npm run measure:tool` repeats this with the clients that you have, a local server and a stand-in for the model, so it
needs no account.

`wl discover finish` compares the findings with the records of the client. A client module gives them
with `toolsUsed`. Without it, the brief says that its sources were not checked.

## Situations that you will meet

**It never uses your source.** Look at what you wrote in `--about`. The model only has that line to choose. *Decisions
about prices since 2024* says more than *Wiki*.

**It brings pages and pages.** Print less. What helps is the paragraph with its address, and not the document.

**The place asks for a sign-in.** Sign in once with your client, in your own session. In a turn that `wl` starts nobody
can do it.

## Questions

**Does the model see everything that is there?** It sees what your command prints, or what the tool of your client
answers.

**Can a source be required?** Yes, with `research-required`. Then no research ends without it.

**Related:** [Research a question](../steps/research.md) · [How a research is checked](../reference/research.md)

<!-- navigation: npm run docs writes it -->

---

[← Have it tell you somewhere else](notifications.md) · [All the pages](../pages.md) · [Write an angle →](angle.md)
