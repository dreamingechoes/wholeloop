# Criteria against the running change

Read this when `wl plan start` prints `App:`. The repository has declared how its app starts, so
a criterion can be checked against the change while it runs:

`— checked by app command "<command>"`

During each attempt, after the checks pass, `wl` starts the app from the build's worktree on a
free local port and waits until it answers. It then runs each app command with
`WHOLELOOP_APP_URL` set to the app's address, such as `http://127.0.0.1:51234`, and stops the app
afterwards. The command passes when it exits 0. Do not start the app yourself.

## When to use it

Use an app command for behaviour that only shows while the app runs: what an endpoint answers,
what a page contains, a redirect, a status code. Prefer it to "checked by the person" whenever a
program can see the behaviour. Keep the person for look and feel.

Success lines cannot use it: they are read after release from the production origin.

## Many paths, one app

Every app criterion of an attempt runs against the same app, in the order of the spec. Each one
can call any path under `WHOLELOOP_APP_URL`, so a list, a detail and a filter are three criteria:

```markdown
- [ ] The list shows the products — checked by app command `curl -fsS "$WHOLELOOP_APP_URL/products" | grep -q "Red chair"`
- [ ] The detail shows the price — checked by app command `curl -fsS "$WHOLELOOP_APP_URL/products/42" | grep -q "120"`
- [ ] Filtering keeps only red products — checked by app command "node .wholeloop/work/<slug>/filter.mjs"
```

State carries over: a record an earlier criterion creates is there for the next one. Order the
criteria so that each one finds what it needs, and say so in Context when it matters.

A flow across several pages, such as opening the list, then a detail, then applying a filter, is
one criterion checked by a script next to the spec, always named `.wholeloop/work/<slug>/<file>`. It
can use `fetch` in Node, or the repository's own browser test tool, such as
`npx playwright test e2e/filter.spec.ts` with its base URL read from `WHOLELOOP_APP_URL`. `wl`
ships no browser: use one only if the repository already has it.

## Data, login and services

- **Data.** The app starts with whatever `app-start` gives it. If criteria need records, the
  repository seeds them in `app-start`, such as `npm run seed && npm run dev`. Ask the person
  before changing that setting.
- **Login.** A page behind a login is reached by a script that signs in with a test user. Its
  credentials come from environment variables the person sets, never from the spec, a script or
  a fixture.
- **Several services.** `app-start` may start a frontend and an API together. `app-ready` lists
  what each one answers, such as `/ http://127.0.0.1:4000/health`.

## What the results mean

- **passed**: the command exited 0 against the running change.
- **failed**: it exited with another code. Its output is the evidence.
- **not run**: the app did not start or answer in time, the checks failed first, or
  `run.project` is bound, because app criteria only run on the person's machine for now. The
  reason and the app's last output lines go to the reviewer.

For a fix or feature, `wl` also starts the app from the base commit and runs the passing app
commands against it. A command that fails there is `sensitive`, proof that it needs the change.
One that passes on both is `kept`. An app criterion can be the sensitive proof a fix needs.
