<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl doctor**

# wl doctor

> **In short.** Says what works, what is missing and how to correct it: your clients, your tools, your folders and your
> settings. It changes nothing.

<!-- generated: usage -->

```text
wl doctor [<client> | --all] [--json]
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

- Something does not work, and you do not know whether it is `wl`, your client or your project.
- You have just installed it, or moved to another computer.
- You are about to tell us about a problem. Its output is what we ask for first.

## In your client

Ask for it in your own words:

```text
Run wl doctor and tell me what I have to correct, one thing at a time.
```

## In a terminal

**Look at everything that needs your attention:**

```text
$ wl doctor
In the way
  Nothing.

Ready
  ✓ wl          0.1.0, on your PATH
  ✓ clients     claude: skills, rule and folder
  ✓ store       ~/.local/share/wholeloop
  ✓ headless    claude for the plan and the build
  ✓ repository  github signed in, 0 sources of rules
  ✓ recipes     19 loaded, 3 fit this repository: wl config detect
  ✓ decisions   yours, because this is your own terminal.

wl doctor --all shows every check. wl doctor <client> looks at one client.
```

The sign in front says how it is: `✗` is in the way, `·` is worth a look, and `✓` works.

**Look at one client.** It also looks at whether `wl` can read its sessions, which is how it knows that it was you who
answered:

```sh
wl doctor claude
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<client>` | Look at one client in more detail, such as whether its records can be read. | Decisions or costs are not recorded in that client |
| `--all` | Look at every client and at what is optional too, such as tools and left worktrees. | You want to see what is optional too |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/doctor@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | Something needs your attention. | Each line says what to do. The first one is usually the reason of the rest |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Install it in your client](install.md) · [Where files are](../files.md)

<!-- navigation: npm run docs writes it -->

---

[← wl setup](setup.md) · [All the pages](../../pages.md) · [wl install →](install.md)
