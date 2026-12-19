# Getting started

Install `wl`, add the [skills](philosophy.md#skill) to your [coding client](philosophy.md#client),
and use both in a [target repository](philosophy.md#target-repository).
See the [concepts](philosophy.md#glossary) for the terms used throughout this guide.

## Install from source

Requires Node 22.13 or newer.

```sh
git clone git@github.com:dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link        # puts wl on your PATH
wl --version
```

Install the shared skills for your client, then invoke them with its prompt form.

| Client | Install | Example |
| --- | --- | --- |
| Claude Code | `wl install claude` | `/wl-plan Trim names` |
| Codex | `wl install codex` | `$wl-plan Trim names` |
| OpenCode | `wl install opencode` | `@wl-plan Trim names` |

Use `--scope project` to install for one repository. The command shows where to add the client
[permission rule](philosophy.md#permission-rule). OpenCode runs every shell command without asking unless a rule says otherwise, so its
install prints two rules in order: every shell command asks, then `wl *` is allowed. `wl doctor
opencode` reports whether other shell commands ask, and that a running OpenCode service keeps
the configuration it started with until it restarts. See the [Codex sandbox settings](../adapters/codex/README.md#sandbox-permissions) and
[OpenCode permissions](../adapters/opencode/README.md#sandbox-permissions) for details.
`wl doctor` reports
the current session and how it identified it. When one client starts another, the nearest
recognised client process wins and doctor lists the other session variables it ignored. If
neither process can be identified, events carry no session and `wl cost` falls back to time.
Run `wl doctor <client>` to check one installation, see its skill prompt and guidance, and
verify that the current session can be read for the cost report. It also shows the client's
permission notes when available.

## Your first change

Open a coding client in the Git repository where you want to make a change. The repository should
have its own [check](philosophy.md#check) command, such as `npm test`. Use `wl doctor` in your terminal to verify your
installation and [store](philosophy.md#store). The following example changes a title helper to collapse repeated spaces.

1. Invoke the plan skill with your idea, for example `/wl-plan Collapse repeated spaces in titles`
   in Claude Code, `$wl-plan Collapse repeated spaces in titles` in Codex, or
   `@wl-plan Collapse repeated spaces in titles` in OpenCode. The agent chooses a [slug](philosophy.md#slug)
   and writes a [spec](philosophy.md#spec) with [acceptance criteria](philosophy.md#acceptance-criterion).
2. Review the document and answer its questions in the client. The agent runs `wl plan check` to
   show what you approve, and `wl plan approve <slug>` records your approval. If the document
   changes, review the new version before approving it.
3. Follow the build command printed by the plan. The change runs in a separate
   [worktree](philosophy.md#worktree). The agent runs `wl check --for <slug>` against the
   repository's own checks; the passing result is recorded for the exact tree.
4. Review the result when your settings ask you to. The agent runs `wl build commit <slug> --message "fix(titles): collapse spaces"` with
   the repository's commit convention and opens a draft pull request with `wl pr <slug>`.
   Invoke `/wl-review <slug>` in Claude Code, `$wl-review <slug>` in Codex, or
   `@wl-review <slug>` in OpenCode to read the approved spec and committed change in a fresh
   session. Review the pull request and merge it yourself when ready.

You can run `wl status`, `wl next` or `wl --help` from your own terminal at any point. The
[loop guide](loop.md) explains the complete sequence including release and learn. See
[autonomy](autonomy.md) for what a personal policy can delegate and [commands](commands.md) for
usage details.

## Permissions

If a command is refused, the skills ask for the exact command they need, explain why and wait.
The refusal covers the same work through a binary, a package runner or script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call. Research,
framing and planning edit only the file for their step, inside the repository. Review and learn
read the repository without editing files.

## Development

```sh
npm run check   # lint, typecheck, build and tests; ends with CHECK PASS or CHECK FAIL
```

`npm ci` installs a `pre-push` hook that runs the same check. See [AGENTS.md](../AGENTS.md) for conventions.
For serial cases that start from the same real build, the test fixtures restore the checkout,
event log and local origin before each case. The smoke harness test runs the scenarios
with a local client fixture. Use `npm test -- --reporter=json --outputFile=/tmp/wholeloop-tests.json`
for per-file timings.
See [measurement](../measure/README.md) for running a milestone smoke test on the fixture project,
selecting a model and reading the report.

Run `npm run docs` after changing command usage or the documented extension interfaces. The gate
checks the generated sections and relative links.

## License

MIT
