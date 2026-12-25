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

## See one change first

```sh
wl tour                                        # an invented change, from its idea to its result
```

It takes less than a minute and needs only Node.js and Git. A script plays the model and another one the
code host, and it says so. The commands, the checks, the commit, the records and the page are the ones
of any other work, so you see `wl` refuse a change that was reported as done and was not. You approve the
[spec](philosophy.md#spec) with a key. With `--alone`, or without a terminal, a
[policy](autonomy.md) decides and each decision says so.

Everything is in a temporary folder with records of its own, and nothing of yours is read or changed. The
folder is removed at the end, unless you add `--keep`.

## Get a repository ready

In the Git repository where you want to make a change:

```text
$ wl setup
Ready
  Code host  GitHub, signed in

1 of 5  Which command proves that a change works?
  1  ./run-tests --all  from .github/workflows/check.yml
  2  ./lint             from CONTRIBUTING.md
  Or write a command, as you run it yourself.
  Several are possible, as in 1,2.
> 1

2 of 5  Does anything have to run first in a new copy of the project?
  1  ./install-tools  from CONTRIBUTING.md
  2  Nothing
  Or write a command, as you run it yourself.
> 1

3 of 5  How do you want to work?
  1  With me at each decision: the spec, and the result before its commit
  2  With me on the spec, and the rest alone up to a draft pull request (recommended)
  3  Alone from the task to a draft pull request, within limits that I see now
>
```

The project can use any language and any tools. `wl` needs one thing from it: a command that ends with 0
when a change is right. It asks only what the repository does not say:

- **Which command proves a change**, and what has to run before it. `wl` reads your pipelines, task
  runners, documents and scripts as text, runs none of them, and offers what it finds with its file. A command
  that needs a secret, a service or a variable of the code host is left out. When the project already
  declares its checks in a way that `wl` knows, it does not ask. Write `none` to go on without one, and then
  nothing can be built until you declare it.
- **How you want to work.** Alone means a [policy](philosophy.md#policy). You read its limits and the day
  it ends before you give it, and it is only for this repository. Your `approvals` here become `none`, because a
  decision that is kept for you is also kept from a policy.
- **Which clients can work in this project.** `wl` starts no other here, whatever your other projects use.
  One can do everything, or you say who plans, who builds the easy, the normal and the hard
  [tasks](autonomy.md), and who reviews, each with its model, as in `codex:<model>`.
- **Where the tasks are**, when you have a tracker that `wl` can read.
- **Which other tools `wl` should read**, when it finds signs of one.

Then it shows everything that it will write, and writes it when you answer `y`. The next repository
proposes the same answers, so Enter is enough. A setting that a team shares goes before yours.

**From your client.** The skill `wl-setup` asks the same questions there, with the same recommendations, and
shows what the answers write before you accept them: `/wl-setup` in Claude Code, `$wl-setup` in Codex or
`@wl-setup` in OpenCode. One thing has to happen first in a terminal, and only once: `wl install
<claude|codex|opencode>`, because the client cannot have the skill before. It then works in every
repository. To work alone, `wl` needs your answer in the session after it showed you the limits. If it cannot
find one, it writes nothing and asks you to run `wl setup` yourself.

`wl setup --page` prints all of it without asking, with the command that applies it, and so does `wl setup`
where there is nobody to ask:

```sh
wl setup --page
wl setup --apply 4f2a91 check.test="./run-tests --all" prepare=./install-tools work=spec client=codex,opencode easy=opencode:<model> tasks=github-issues --preview
wl setup --try                                 # proves that a build can work here
```

The page says what is ready, proposes a few choices with a reason, and names what is in the way
of a first change with the command that solves it. The code names what you read: if something changed
since then, nothing is applied. `--preview` says what the answers would write. In the session of a
client, `wl` applies them only after you have answered to that.

Applying installs the skills in your client, saves your choices as personal settings and names every
file that it writes outside the repository. It never replaces a value that is already set, and
`<choice>=none` leaves one out. With `--shared`, the choices about the repository go to
`.wholeloop/config.json` for you to commit. The client and its models stay personal.

When the trial cannot find a program or a file that your command names, it says which one and asks for the
command again. When the checks pass, it also says whether `wl` can read which tests ran, and how to teach it:
see [the evidence of a test in any stack](loop.md#the-evidence-of-a-test-in-any-stack).

The trial runs the setup and the [checks](philosophy.md#check) in a disposable
[worktree](philosophy.md#worktree) of the main branch. When a failure names a file that Git ignores,
such as `.env`, it proposes the link that a build needs.

Add the [permission rule](philosophy.md#permission-rule) that the command prints, and restart the
client. `wl install <claude|codex|opencode>` adds one more client, and `--scope project` installs the
skills for one repository. See the [Codex sandbox settings](../adapters/codex/README.md#sandbox-permissions)
and [OpenCode permissions](../adapters/opencode/README.md#sandbox-permissions) for what each one asks.
`wl doctor` starts with what is in the way and the command for it, and `wl doctor --all` shows every check. `wl doctor <client>` checks one installation, and whether its session can be read for the cost report.

## Your first change

Open your coding client in the repository that you prepared. The following example changes a title
helper to collapse repeated spaces.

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

To see all your work, with what needs you first, open its page: `/wl-view` in Claude Code, `$wl-view`
in Codex, `@wl-view` in OpenCode or `wl view` in a terminal. Add a slug to start at one piece of work.
Its buttons copy commands, which you can run in your terminal or paste in your client.

You can run `wl status`, `wl next` or `wl --help` from your own terminal at any point. The
[loop guide](loop.md) explains the complete sequence including release and learn. See
[autonomy](autonomy.md) for what a personal policy can delegate and [commands](commands.md) for
usage details.

### In your own terminal

When you run a command yourself, `wl` makes its text easier to read:

- Green is right, yellow needs you, red is wrong and grey is secondary. The marks and the words are
  the same without colour.
- Lines break at the width of the terminal. A path or a command stays whole, to be copied.
- `wl check`, `wl setup --try`, `wl run` and `wl factory` say what they are doing and for how long.
  That line disappears at the end.
- `wl` without a command, in a repository, prints what waits for you and the next command.

An agent, a pipe, a file and `--json` always get the plain text. To have it in your terminal too, run
`wl config set terminal plain`; `wl config set terminal rich` brings the look back. `NO_COLOR` and
`TERM=dumb` have the same effect as `plain`.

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
See [measurement](../measure/README.md) for running a milestone smoke test on the fixture project,
selecting a model and reading the report.

Run `npm run docs` after changing command usage or the documented extension interfaces. The gate
checks the generated sections and relative links.

## License

MIT
