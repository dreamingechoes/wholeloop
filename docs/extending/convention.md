<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write a convention**

# Write a convention

> **In short.** `wl setup` finds the checks of a project because it knows how each kind is usually checked. For one that
> it does not know, you write that once, in a file without code.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [The file](#the-file)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have several projects of the same kind, and in each one `wl setup` asks you the same.

**For one project you do not need it.** Say the command once with `wl config add-check`. Any language and any tool works
that way.

## The file

A convention says how a kind of project is checked, so its next repository is ready without a question. It is one
JSON file with data and no code. Imagine a language whose projects have a `zed.project` file and a tool called
`zed`. Save this as `conventions/zed/convention.json` in your per-user store, or in
`.wholeloop/conventions/zed/` for everybody who uses the repository:

<!-- example: convention -->

```json
{
  "title": "Zed",
  "detect": { "files": ["zed.project"] },
  "launcher": { "default": "zed", "files": { "zedw": "./zedw" } },
  "checks": [
    { "name": "lint", "command": "{launcher} lint", "when": [{ "files": ["zed.project"], "has": "^lint = true" }] },
    { "name": "test", "command": "{launcher} prove --all" }
  ],
  "prepare": [{ "file": "zed.pins", "command": "zed fetch --pinned" }],
  "tests": ["proofs/**"],
  "lines": "passed=DONE {name} in {any};failed=BROKEN {name} in {any}"
}
```

- **`detect`** is the file at the root that gives it away. `*.zed` finds any name, and `has` is a regular expression
  that one of the files has to match.
- **`checks`** are the commands that prove a change. The first one of each name that applies is used, and `when` is
  what the project needs to have. A command never runs to find out.
- **`launcher`** is what starts the tool, by the file that says it. The commands use it as `{launcher}`.
- **`prepare`** is what a new copy of the project needs, by the file that pins it.
- **`tests`** are the files of the tests that have no usual name, and **`lines`** or **`report`** say how to read
  [which ones ran](../reference/evidence.md#the-evidence-of-a-test-in-any-stack).
- **`targets`** reads names from the file, as the ones of a task runner: `key` is a key of a JSON file and `pattern` is
  a regular expression whose first group is the name. `run` says how one runs, with `{name}`, `everything` names the
  ones that include all the others, and each check has the `targets` that can be it. With `"runner": true` it goes
  before the languages.
- **`members`** reads the folders of a workspace in the same way.

Then `wl check --list` says what it finds, and `wl setup --try` proves it in a separate worktree. One with the name of
another replaces it: the one of the repository goes first, then yours, then the one of `wl`. The
[ones that come with `wl`](../../conventions) are good examples, and [convention@1](../../schemas/convention@1.json) is
the format. A convention that comes with `wl` also needs a small project in `test/check/conventions.test.ts`.

## Situations that you will meet

**It proposes the wrong command.** Look at `when`. The first check of each name that fits is used, so put the most
particular one first.

**The checks pass, and no test has a name.** `wl` does not understand what the tool prints. Say it with `lines`, or
better with `report` if the tool can write one.

## Questions

**Does it run anything to find out?** No. It only looks at which files there are and what they say.

**Can I send it to you?** Please do. It needs a small project that proves it, as the last part says.

**Related:** [Checks](../reference/checks.md) · [`wl check`](../reference/commands/check.md) ·
[How a criterion is proven](../reference/evidence.md)

<!-- navigation: npm run docs writes it -->

---

[← Write a maintenance routine](routine.md) · [All the pages](../pages.md) · [Run in another environment →](environments.md)
