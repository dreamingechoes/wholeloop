# wholeloop

[![Check](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml/badge.svg)](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml)

wholeloop helps you take an idea to a reviewed pull request with a coding agent, through one short
loop. Agree a spec, implement it on its own branch, prove the result with your project's own
checks, and open a pull request. The `wl` command runs checks, records results and commits
exactly what passed. The skills work with Claude Code, Codex and OpenCode.

The full loop also covers discovery, framing, release and learning from the outcome. Every
phase can be used on its own. See the [philosophy and concepts](docs/philosophy.md) for the design.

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

Install the skills in the client you use:

| Client | Install | Plan example |
| --- | --- | --- |
| Claude Code | `wl install claude` | `/wl-plan Trim names` |
| Codex | `wl install codex` | `$wl-plan Trim names` |
| OpenCode | `wl install opencode` | `@wl-plan Trim names` |

Follow the printed installation instructions for the client's permission rule and run
`wl doctor <client>` to check the installation. The [getting started guide](docs/getting-started.md)
covers each client in more detail.

## Code hosts

The core loop works with GitHub (using `gh`) and GitLab (using `glab`). Sign in with
the host's CLI and run `wl doctor` to see the selected host, its source and sign-in state.
Wholeloop detects the host from `origin` and defaults to GitHub. Set `wl config set host gitlab`
or `wl config set host github` to override detection, including on self-hosted instances.
GitLab opens merge requests and reads pipeline status. Hosted review with CI and comments
and factory integration currently require GitHub.

## Your first change

In the project where you work, open your client and invoke its plan skill with an idea, for
example "Collapse repeated spaces in titles". The agent prepares a [spec](docs/philosophy.md#spec)
with acceptance criteria. Read it and approve it when it expresses the change you want.

Follow the build command the plan prints. The agent implements the change in its own [worktree](docs/philosophy.md#worktree),
runs the project's checks, and asks for approval where your settings require it. A passing
check records the exact tree that can be committed. Once the draft pull request opens, review
it with the review skill in a fresh session and decide when to merge.

For fixes and features, a test-backed criterion is tried on the base commit in a disposable
worktree with only the changed test files. The default `test-sensitivity` setting requires a
fix or feature with test-backed criteria to have at least one sensitive test that fails or
otherwise fails to pass without the change. Existing tests that pass on both trees are kept
behaviour. Both kinds of evidence appear in the pull request. Use `reported` to report without blocking an insensitive
test, or `off` to skip the trial.

When the repository sets `app-start`, a criterion can be checked by app command: `wl` starts the
change on a local port, runs the command against it with `WHOLELOOP_APP_URL`, and stops it. A
list, a detail and a filter are three such criteria against one running app, in spec order.

The same review skill accepts a teammate’s pull request number, URL or branch. `wl review start`
pins the change and records findings locally; the person chooses whether to post them. For a
wholeloop draft, `wl pr <slug> --status` records CI and reviewer feedback. `wl run <slug>` can
reopen a bounded follow-up under your approvals or policy, and stops for questions.

The [getting started guide](docs/getting-started.md#your-first-change) walks through every step.
Run `wl status` to see what needs you, `wl log` to see what happened since you last looked, or `wl next` for the next step.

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
