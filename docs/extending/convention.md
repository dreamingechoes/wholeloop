<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write a convention**

# Write a convention

Teach wl the checks of a tool or a language with one file.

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

Then `wl check --list` says what it finds, and `wl setup --try` proves it in a separate worktree. One with the name
of another replaces it: the one of the repository goes first, then yours, then the one of `wl`. The
[ones that come with `wl`](../../conventions) are good examples, and
[convention@1](../../schemas/convention@1.json) is the format. A convention that comes with `wl` also needs a small
project in `test/check/conventions.test.ts`.

<!-- navigation: npm run docs writes it -->

---

[← Write a maintenance routine](routine.md) · [All the pages](../pages.md) · [Run in another environment →](environments.md)
