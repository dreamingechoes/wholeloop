<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of places and appearance**

# Settings of places and appearance

Where the work and its files live, how a branch is called and how `wl` looks.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Where the work lives](#where-the-work-lives)
- [How things are called and look](#how-things-are-called-and-look)
- [An example](#an-example)
<!-- end of the contents -->

## Where the work lives

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `workspace` | Where [specs and worktrees](../files.md#where-everything-lives) go: your own folder, or `.wholeloop/` in the repository | `user` or `repository` | `user` | Anyone |
| `worktrees` | Whether a build has a folder of its own. `off` builds in your checkout, on the branch of the build | `on` or `off` | `on` | This repository |
| `proof-folder` | Where [the proof of each change](../../guides/proof.md#write-the-page) that a policy finished is left | A folder outside the project, as in `~/proofs`, or `none` | `none` | Anyone |
| `host` | The code host, when the address of `origin` does not say it | `github` or `gitlab` | `github` | This repository |

## How things are called and look

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `branch` | The name of the branch of a build | A pattern with `{slug}`, as in `{type}/{issue}-{slug}` | `{type}/{issue}-{slug}` | This repository |
| `attribution` | Whether a commit names the co-authors that the model adds | `drop` or `keep` | `drop` | Anyone |
| `terminal` | Colour, progress and lines of the width of your terminal, or the text that a pipe gets | `rich` or `plain` | `rich` | Only you |

## An example

Branches with the name of the change first, and plain text in every terminal of yours:

```sh
wl config set branch {slug}-{issue}
wl config set terminal plain
```

<!-- navigation: npm run docs writes it -->

---

[← Settings of the factory](factory.md) · [All the pages](../../pages.md) · [Checks →](../checks.md)
