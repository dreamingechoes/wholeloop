# wholeloop

wholeloop helps you take an idea to a reviewed pull request with a coding agent, through one short
loop: agree a spec, let the agent implement it on its own branch, prove it with your project's own
checks, and open a pull request. The `wl` command does the deterministic work (running checks,
recording results, committing exactly what passed), so the agent needs few tool calls and its
"done" is always backed by evidence.

It starts with Claude Code, and is built so other coding agents can be added without changing the
core or the skills.

## Status

Early development; not published yet. Plans, decisions and progress live in the
[issues](https://github.com/dreamingechoes/wholeloop/issues) and the milestone board.

## The loop

1. `/wl-plan <idea>`: the agent drafts a short spec with acceptance criteria; you approve it.
2. `/wl-build <slug>`: the agent implements it on `wl/<slug>` and runs `wl check` until the
   project's checks pass, up to a limit.
3. You review the result; `wl build commit` commits exactly what passed.
4. `wl pr <slug>` opens a draft pull request with the spec and the check results.
5. `wl status` shows where every piece of work is.

## Install from source

Requires Node 22 or newer.

```sh
git clone git@github.com:dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link        # puts wl on your PATH
wl --version
```

## Development

```sh
npm run check   # lint, typecheck, build and tests; ends with CHECK PASS or CHECK FAIL
```

`npm ci` installs a `pre-push` hook that runs the same check. See `AGENTS.md` for conventions.

## License

MIT
