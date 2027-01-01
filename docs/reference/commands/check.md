<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl check**

# wl check

> **In short.** Runs the checks of your project, such as its tests, and shows only what failed. It is how `wl` knows
> that a change works, and you can use it at any moment.

<!-- generated: usage -->

```text
wl check [--list] [--bail] [--timeout <seconds>] [--json] [--for <slug>]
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

You will rarely have to: when you build with `/wl-build`, it runs after each attempt. It is useful by itself when you
want to:

- know whether everything passes, without reading three hundred lines of output;
- see which checks `wl` will ask of a change;
- check something that you wrote by hand.

## In your client

You can ask for it in your own words. The model runs it and reads the result:

```text
Run wl check. If something fails, tell me why before you change anything.
```

It works because the output is short. The model gets the failure and not the whole log, so it costs few tokens and
leaves room for the work.

| Who runs it | What for |
| --- | --- |
| `/wl-build` in Claude Code, `$wl-build` in Codex, `@wl-build` in OpenCode | After each attempt, as `wl check --for <slug>` |
| `wl run` and the factory | The same, without a conversation |
| You | Whenever you want to know |

## In a terminal

**Everything passes:**

```text
$ wl check
✓ test  0.3s
PASS (1 checks, 0.3s)
```

**Something fails.** You see the name of the test, what it expected and where it is:

```text
$ wl check --bail
✗ test  0.3s
    ✖ the month has its name (0.4ms)
    ℹ tests 2
    ℹ suites 0
    ℹ pass 1
    ℹ fail 1
    ✖ failing tests:
    …
FAIL (1 of 1 checks)
```

**See what it runs, without running it.** It says where it found each one:

```text
$ wl check --list
test: node --test --test-reporter=spec
```

Is something missing there? Declare it. Any command that ends with 0 when all is well can be a check:

```sh
wl config add-check test "npm run test"
wl config add-check lint "npm run lint"
```

Once you declare one, `wl` stops guessing and runs only the declared ones. That is why the example declares both.

**Check a change against its plan.** With `--for`, it runs in the folder of that change and also looks at each
criterion:

```text
$ wl check --for clear-dates
✓ test  0.3s
PASS (1 checks, 0.3s)
Criteria:
  ✓ The month has its name: test "the month has its name" passed in test; test "the month has its
    name" fails without the change, passes with it
  ◦ An invoice is easy to read: for the person
Attempt 1 of 3.
```

| Sign | What it means |
| --- | --- |
| `✓` | It was proven. For a test, it also failed without the change |
| `✗` | It failed, and the reason follows |
| `-` | It did not run, and the reason follows |
| `?` | `wl` could not tell. It is never counted as passed |
| `◦` | It is for you to look at |

`Attempt 1 of 3` is the limit of the build: each `--for` counts as one. A plain `wl check` counts nothing.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--list` | Say which checks there are and where they come from. It runs none. | The first time in a project |
| `--bail` | Stop at the first check that fails. | The checks are slow, and one failure is enough |
| `--timeout <seconds>` | The most that each check can take. Without it, the one of the repository, or 600. | One of them hangs |
| `--json` | Print one object for a script. | A script reads it |
| `--for <slug>` | Check that build against its spec too, and record the result. It counts as an attempt. | You wrote the code of a build by hand |

`--json` prints `wholeloop/check@2` or `wholeloop/check-list@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A check failed. | Read the failure. It has the name of the test, and what it expected |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Build a change](../../steps/build.md) · [How a criterion is proven](../evidence.md) ·
[Settings of the checks](../settings/checks.md)

<!-- navigation: npm run docs writes it -->

---

[← wl build](build.md) · [All the pages](../../pages.md) · [wl confirm →](confirm.md)
