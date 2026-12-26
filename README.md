<img src="docs/images/symbol.svg" alt="" width="72">

# wholeloop

[![Check](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml/badge.svg)](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml)

wholeloop helps you take an idea to a reviewed pull request with a coding agent, through one short
loop. Agree a spec, implement it on its own branch, prove the result with your project's own
checks, and open a pull request. The `wl` command runs checks, records results and commits
exactly what passed. The skills work with Claude Code, Codex and OpenCode.

The full loop also covers discovery, framing, release and learning from the outcome. Every
phase can be used on its own. See the [philosophy and concepts](docs/philosophy.md) for the design.

## See it work

Once `wl` is [installed](#install), one command takes an invented change from its idea to its result:

```text
$ wl tour
An invented project, in a folder of its own. A script plays the model, and another the code host.
Everything else is the real wl.

1  Spec     Titles keep repeated spaces. 2 criteria, each with its test.
            Approve it? [Enter]
2  Build    The model says: "Done, all tests pass."
            wl ran them: 1 of 2 criteria failed, "Several spaces become one".
            Nothing was committed.
3  Build    Corrected. wl ran them again: 2 of 2 criteria passed.
```

It goes on with the review, the pull request and a number read after the release. It needs Node.js and
Git, and no client, account or network. It writes only in a temporary folder, which it removes at the
end. `wl tour --alone` asks nothing: a policy decides, and each decision says so.

## Install

Requires Node 22.13 or newer and Git. Install from source:

```sh
git clone git@github.com:dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link
wl --version
```

Then, in the repository where you want to make a change:

```sh
wl setup
```

It says what is ready and asks only what the repository does not: how much `wl` decides alone, which
clients and models work here, and where the tasks are. Nothing is written until you accept the summary.
In a client, `/wl-setup` in Claude Code, `$wl-setup` in Codex or `@wl-setup` in OpenCode asks the same, in any
repository. The client needs the skills first, so run `wl install <claude|codex|opencode>` once.

At the end `wl setup` installs the skills in the clients that you chose and keeps your settings outside the repository. `wl setup --try` then proves that a
build works there. The [getting started guide](docs/getting-started.md) follows it to a pull request.

## Code hosts

The core loop works with GitHub (using `gh`) and GitLab (using `glab`). Sign in with
the host's CLI and run `wl doctor --all` to see the selected host, its source and sign-in state.
Wholeloop detects the host from `origin` and defaults to GitHub. Set `wl config set host gitlab`
or `wl config set host github` to override detection, including on self-hosted instances.
GitLab opens and reviews merge requests, and reads their pipeline and comments. Factory integration
currently requires GitHub.

## Your first change

In the project where you work, open your client and invoke its plan skill with an idea:
`/wl-plan Collapse repeated spaces in titles` in Claude Code, `$wl-plan …` in Codex or
`@wl-plan …` in OpenCode. The agent prepares a [spec](docs/philosophy.md#spec)
with acceptance criteria. Read it and approve it when it expresses the change you want.

Follow the build command the plan prints. The agent implements the change in its own [worktree](docs/philosophy.md#worktree),
runs the project's checks, and asks for approval where your settings require it. A passing
check records the exact tree that can be committed. Once the draft pull request opens, review
it with the review skill in a fresh session and decide when to merge.

For fixes and features, at least one new test must fail without the change. The
[`test-sensitivity`](docs/loop.md#settings) setting relaxes or skips that trial.

When the repository sets `app-start`, a criterion can be checked by app command: `wl` starts the
change on a local port, runs the command against it with `WHOLELOOP_APP_URL`, and stops it. A
list, a detail and a filter are three such criteria against one running app, in spec order.

The same review skill accepts a teammate’s pull request number, URL or branch. `wl review start`
pins the change and records findings locally; the person chooses whether to post them. For a
wholeloop draft, `wl pr <slug> --status` records CI and reviewer feedback. `wl run <slug>` can
reopen a bounded follow-up under your approvals or policy, and stops for questions.

`wl review run <target>` reviews a change from several angles at the same time, each with its own question and, when you
choose it, its own client and model. A second reviewer tries to refute what they find, and `wl` counts the score.
With `review-minimum`, a build is [held back until every angle reaches it](docs/loop.md#hold-a-build-back-until-its-review-is-good-enough).

No step needs the ones before it. A research can end in its brief, `wl pr start <branch>` [proposes a branch that you wrote](docs/loop.md#proposing-a-branch-that-you-wrote),
and `wl learn start` [measures a change that shipped without `wl`](docs/loop.md#measuring-a-change-that-was-not-built-with-wl).

Before you let `wl` decide alone, `wl policy rehearse` [tries the grant in an invented project](docs/autonomy.md#try-a-grant-before-giving-it) with your settings: a task that is closed halfway, a computer that stops during a merge, a flag that somebody else moved.

When one change is not enough, `wl goal start` agrees [a result with its number](docs/loop.md#working-towards-a-goal), such as a page under 200 KB, and `wl` measures how far it is.

The [getting started guide](docs/getting-started.md#your-first-change) walks through every step.
Run `wl status` to see what needs you, `wl log` to see what happened since you last looked, or `wl next` for the next step.
On its own, `wl` prints what waits for you and the next command.

`wl view` in a terminal, `/wl-view` in Claude Code, `$wl-view` in Codex or `@wl-view` in OpenCode opens all of it in your browser: what needs you in every project, how each change goes, and whether the
released ones helped. It is one file on your machine, which [reads the records and sends nothing](docs/loop.md#seeing-all-the-work-in-a-page).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/view-dark.png">
  <img src="docs/images/view.png" alt="The page of wl view with invented projects: on the left, four pieces of work that need the person, and on the right one of them, with its question, its five phases and its numbers before and after">
</picture>

`wl view <slug> --to proof.html` writes [the proof of one change](docs/loop.md#sending-the-proof-of-a-change) for somebody who does not have your records: what was asked, how each criterion is proven, what the review said and who decided each step.
Only what fails without the change is called proven, and the paths, names and addresses of your machine stay out.
Whoever receives it runs `wl view --verify proof.html` in their own clone to see whether [it speaks of the files that they have](docs/loop.md#checking-a-proof-that-you-received).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/proof-dark.png">
  <img src="docs/images/proof.png" alt="The proof of an invented change: what was asked, and four criteria. One is proven, one held before the change, one was not tried without it and one was judged by a person">
</picture>

In your own terminal, `wl` uses colour, lines of its width, and a line that says what a slow command is doing. Run `wl config set terminal plain` to go back to the plain text.

## Documentation

- [Getting started](docs/getting-started.md) — installation, client permissions and a first change.
- [Philosophy and concepts](docs/philosophy.md) — principles and glossary.
- [The loop](docs/loop.md) — each phase, approvals, checks, release and learning, with settings.
- [Autonomy](docs/autonomy.md) — policies, endpoints, answering stops and queued work.
- [Extending](docs/extending.md) — client adapters, recipes and repository steps.
- [Command reference](docs/commands.md) — every command and usage form, generated from the CLI.

## Status and development

Development from source. Plans, decisions and progress live in the
[issues](https://github.com/dreamingechoes/wholeloop/issues) and milestones. Every pull request runs
the gate on Linux and macOS and checks the packed package in isolation.

Use `npm run check` to run the gate. Contribution conventions are in [AGENTS.md](AGENTS.md).

MIT
