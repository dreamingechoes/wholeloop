# Settings

What can be changed, who it applies to and what happens without it.

## Every setting

Every preference has a default, and a repository changes only what it needs, with `wl config set`.
`wl config show` starts with what was changed and which file sets it, and `--all` lists every setting.
[`wl setup`](../getting-started.md#get-a-repository-ready) proposes the few that a repository usually needs.

| Setting | Default | What it decides |
| --- | --- | --- |
| `approvals` | `spec-and-result` | How often the loop stops for the person |
| `branch` | `{type}/{issue}-{slug}` | The branch name for each build |
| `verify` | `standard` | How far the agent checks the person's criteria before handing over: `criteria` (not at all), `standard` (builds or runs the project, no browser) or `thorough` (also a browser for visual changes) |
| `limit` | `3` | Attempts per build, unless `wl build start --limit` says otherwise |
| `research-sources` | unset | The sources a [research](../steps/research.md#choose-where-a-research-looks) uses, such as `repository,decisions`. Unset uses all of them |
| `research-budget` | `30000` | The output tokens a researched brief may spend, such as `30000` or `30k`. `wl discover check` measures it from the client's records; `wl doctor <client>` says whether they can be read |
| `research-angles` | `off` | Whether a research asks [each source with its own reader](../steps/research.md#ask-each-source-with-its-own-reader). It can also be a personal setting, with `--user` |
| `research-parallel` | `6` | How many readers work at the same time, from 1 to 6. It can also be a personal setting, with `--user` |
| `research-required` | unset | The sources [that a brief needs](../steps/research.md#ask-each-source-with-its-own-reader), such as `usage,decisions`. A personal list adds to the shared one, with `--user` |
| `research-client`, `research-model` | Unset | The client and the model of the readers. Unset uses the client of the session. They can also be personal settings, with `--user` |
| `research.<angle>.client`, `research.<angle>.model` | Unset | The client and the model of one angle, such as `research.numbers.model`. They can also be personal settings, with `--user` |
| `goal-readings` | `3` | How many times a [goal](../guides/goals.md#agree-a-goal) that is read on each commit reads its number there. The middle one counts |
| `goal-patience` | `2` | How many [attempts in a row](../guides/goals.md#attempts) without a gain end a goal |
| `goal-files` | `none` | Paths or patterns, separated by commas, of files that decide [how a goal is measured](../guides/goals.md#attempts) and that its commands do not run by name. An attempt that changes one stops for the person |
| `guides` | unset | [The guide that each model reads](../guides/models.md#choose-the-guide-that-each-model-reads), as patterns such as `local/*=short-own,*=payments`. The ones of the repository are tried before yours |
| `run-review` | `off` | Whether another model [reviews a headless build](../guides/unattended-reviews.md#review-the-build-with-another-model) before its pull request: `on` is one reviewer, and `angles` one for each question. It can also be a personal setting, with `--user` |
| `review-angles` | `correctness,security,guidelines,tests` | The questions of a [review from several angles](../steps/review.md#review-from-several-angles), 8 at most, built-in or [your own](../extending/angle.md#the-file). A shared list is the least that is asked, and a personal one adds to it. It can also be a personal setting, with `--user` |
| `review-parallel` | `4` | How many angles work at the same time, from 1 to 8. It can also be a personal setting, with `--user` |
| `review.<angle>.client`, `review.<angle>.model` | Unset | The client and the model of one angle, such as `review.security.model`. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `build-easy-client`, `build-easy-model`, `build-hard-client`, `build-hard-model` | Unset | The client and the model that [build an easy task and a hard one](../guides/models.md#choose-the-model-by-how-difficult-the-task-is). Unset uses `build-client` and `build-model`. They can also be personal settings, with `--user` |
| `escalate` | `on` | Whether a build with nobody there that fails twice [goes on with the model of the next level](../guides/models.md#choose-the-model-by-how-difficult-the-task-is). It can also be a personal setting, with `--user` |
| `review-minimum` | `none` | The score, from 1 to 10, that every angle has to reach [before a build is committed](../steps/review.md#hold-a-build-back-until-its-review-is-good-enough). It can also be a personal setting, with `--user`, and the higher one counts |
| `reserve-client`, `reserve-model` | Unset | The client and the model that write [reserved checks](../guides/reserved-checks.md#write-them). Once one of the two is set, headless runs get them too. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `reserved-limit` | `3` | How many reserved checks a model writes for a change at most, from 1 to 10. It can also be a personal setting, with `--user` |
| `reserved-for` | `easy,normal,hard` | The difficulties of a task that get reserved checks from a model. It can also be a personal setting, with `--user` |
| `reserved-rounds` | `2` | How many times a [reserved check](../guides/reserved-checks.md#write-them) sends a change back before the build stops for you. It can also be a personal setting, with `--user` |
| `review-rounds` | `3` | How many times a build with a minimum is reviewed before it stops for you. It can also be a personal setting, with `--user` |
| `plan-angles` | `criteria,scope,facts` | The questions of the [review of a spec](../steps/plan.md#review-a-spec-before-you-approve-it), built-in or your own. A shared list is the least that is asked, and a personal one adds to it. It can also be a personal setting, with `--user` |
| `plan-minimum` | `none` | The score, from 1 to 10, that every angle has to reach [before the spec of a change is approved](../steps/plan.md#review-a-spec-before-you-approve-it). It can also be a personal setting, with `--user`, and the higher one counts |
| `plan-rounds` | `2` | How many times a spec with a minimum is reviewed before it stops for you. It can also be a personal setting, with `--user` |
| `plan.<angle>.client`, `plan.<angle>.model`, `plan.<angle>.minimum` | Unset | What one angle of a spec uses and needs, such as `plan.facts.model`. The first two default to `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `review-refute-client`, `review-refute-model` | Unset | The client and the model of the second look at the findings. They can also be personal settings, with `--user` |
| `decision-against` | `off` | Whether another reader writes [the case against a decision](../steps/frame.md#hear-the-other-side-before-deciding) before you take it, on a framed problem or a released change. It can also be a personal setting, with `--user` |
| `against-client`, `against-model` | Unset | The client and the model of that case. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `verify-research` | `off` | Whether `wl discover finish` asks for a [check of the brief](../steps/research.md#check-a-brief-with-another-model) by `review-client` and `review-model`. It can also be a personal setting, with `--user` |
| `plan-budget` | `10000` | The output tokens a plan may spend, questions included, such as `10000` or `10k`. `wl plan check` measures it as `wl discover check` measures research; `wl plan approve` prints what was spent |
| `prd-budget` | `25000` | The output tokens an initiative may spend on its PRD, measured by `wl plan check` |
| `worktrees` | `on` | Whether a new build runs in its own worktree, leaving your checkout untouched. `off` builds on your checkout, switching it to the build's branch, and keeps the working files in the repository |
| `workspace` | `user` | Where [working files and build worktrees](files.md#where-everything-lives) go: `user` is your own folder, `repository` is `.wholeloop/` in the repository. It can also be a personal setting, with `--user` |
| `proof-folder` | `none` | The folder where `wl run` and `wl factory` leave [the proof of each change](../guides/proof.md#write-it) that a policy finished: an absolute path outside the project, or one that starts with `~/`. It can also be a personal setting, with `--user` |
| `spec-template`, `prd-template` | `built-in` | The Markdown file whose [sections a spec or a PRD follows](../guides/rules-and-templates.md#your-own-templates). They can also be personal settings, with `--user` |
| `queue-order` | `source` | [What decides which queued task goes first](../guides/queue.md#choose-which-task-goes-first): `source`, or some of `priority`, `position` and `oldest`. It can also be a personal setting, with `--user` |
| `queue-priorities` | `urgent,high,normal,low` | The names of the priorities in your tracker, the highest first. It can also be a personal setting, with `--user` |
| `queue-incomplete` | `ask` | What happens with a [queued task without acceptance criteria](../guides/questions.md#tasks-without-acceptance-criteria): `skip`, `ask` or `propose`. It can also be a personal setting, with `--user` |
| `queue-states` | `none` | What your board calls [each state of a task](../guides/queue.md#show-the-work-on-your-board), as in `taken=In progress,review=In review`. It can also be a personal setting, with `--user` |
| `queue-assigned` | `skip` | Whether the factory leaves a queued task that has somebody assigned: `skip` or `take`. It can also be a personal setting, with `--user` |
| `queue-authors` | `writers` | Whose tasks the factory starts with nobody there: `writers`, which are the accounts that can write to the repository, names of accounts separated by commas, or `anyone`. What the repository says with `--shared` always counts, and a personal value can only make it stricter |
| `queue-signals` | `after` | When the factory starts [the corrections of signals](../guides/signals.md#let-the-factory-correct-what-fails): `after` the queue, `before` it, or before it only what is `urgent`. It can also be a personal setting, with `--user` |
| `queue-goals` | `after` | When the factory starts [the attempts at a goal](../guides/goals.md#let-the-factory-work-towards-a-goal): `after` the queue or `before` it. It can also be a personal setting, with `--user` |
| `factory-interval` | `5` | The minutes between two looks of [`wl factory --watch`](../guides/factory.md#keep-the-factory-watching) at the queue. It can also be a personal setting, with `--user` |
| `factory-parallel` | `1` | How many tasks the factory works on at the same time, never more than the runs of the policy. It can also be a personal setting, with `--user` |
| `factory-restarts` | `5` | How many times in a row [the factory service](../guides/factory.md#start-the-watch-again-by-itself) starts again after an error, before it gives up and tells you. It can also be a personal setting, with `--user` |
| `factory-pause-after` | `3` | How many tasks in a row can stop for the same cause before [the factory takes nothing new](../guides/factory.md#when-the-problem-is-not-the-task) and asks you, or `off`. It can also be a personal setting, with `--user` |
| `factory-fallback` | None | The clients that a new task uses [while yours cannot work](../guides/factory.md#when-the-problem-is-not-the-task), in order, as in `codex,opencode:provider/model`. It can also be a personal setting, with `--user` |
| `merge-method` | `detect` | How [a policy merges](../guides/merge-alone.md#let-a-policy-merge): `detect`, which uses the usual way of the code host, `squash`, `merge` or `rebase`. It can also be a personal setting, with `--user` |
| `merge-wait` | `60` | The minutes that the pipeline of the default branch can take after a merge of the policy, before you are told. It can also be a personal setting, with `--user` |
| `merge-watch` | `60` | The minutes that `wl` goes on looking at the checks of a merge of the policy [after they passed](../guides/merge-alone.md#let-a-policy-merge), because a host can list another one later. `0` looks only once. It can also be a personal setting, with `--user` |
| `expose-wait` | `24` | The hours that each step of a rollout lasts at least when [a policy takes them](../guides/release-alone.md#release-and-widen-with-nobody-there). A grant keeps the value that you saw |
| `expose-interval` | `15` | The minutes between two readings of a rollout that a policy follows. It can also be a personal setting, with `--user` |
| `policy-rehearsal` | `offer` | Whether a grant that goes further than a draft first needs [a good trial of it](../guides/policy.md#try-a-grant-before-giving-it): `offer` or `require`. Every layer counts, so nobody can take away what the repository asks for |
| `policy-person` | `none` | The decisions that stay with a person [whatever a policy says](../guides/merge-alone.md#let-a-policy-merge), separated by commas: `merge`, `release`, `expose`, `learn`. Every layer counts, so nobody can take away what the repository asks for |
| `signals-action` | `list` | What happens with [a signal that deserves a task](../guides/signals.md#from-a-signal-to-a-task): `list`, `propose` or `create`. It can also be a personal setting, with `--user` |
| `signals-details` | `off` | Whether the task of a signal has its details, which can hold private data. It can also be a personal setting, with `--user` |
| `signals-interval` | `15` | The minutes between two readings of a source of signals by the factory. It can also be a personal setting, with `--user` |
| `signals.<name>.when`, `signals.<name>.ignore` | None | [The rules of a source](../guides/signals.md#from-a-signal-to-a-task), which say what deserves a task. `none` removes one. They can also be personal settings, with `--user` |
| `signals.<name>.urgent` | None | The rule that chooses what goes before the queue, with `queue-signals urgent`. It can also be a personal setting, with `--user` |
| `signals.<name>.per-day` | `3` | How many tasks `wl` makes for that source in a day. It can also be a personal setting, with `--user` |
| `signal-template` | `built-in` | The Markdown file whose [sections the task of a signal follows](../guides/rules-and-templates.md#your-own-templates). It can also be a personal setting, with `--user` |
| `issue-template` | `built-in` | The Markdown file whose [sections a published issue follows](../guides/initiatives.md#publishing-a-plan). It can also be a personal setting, with `--user` |
| `pr-template` | `detect` | The Markdown file that a pull request description follows. `detect` uses the one the code host reads, or the built-in shape without one. It can also be a personal setting, with `--user` |
| `attribution` | `drop` | Whether a commit names the co-authors that the reason of a build adds. Some clients sign the work of their model: `drop` leaves those lines out and says so, and `keep` writes the co-authors as trailers at the end of the commit. It can also be a personal setting, with `--user` |
| `terminal` | `rich` | How `wl` looks in your own terminal: `rich` has colour, lines that fit in it and the progress of a slow command, and `plain` is the text that a pipe or a client gets. It is a personal setting for every repository, and works outside one |
| `agent-programs` | `none` | The names of other programs whose commands [are never your decision](../guides/policy.md#what-counts-as-your-decision), separated by commas, besides the clients that `wl` knows. It is a personal setting for every repository, and only you can take a name off it |
| `setup` | `detect` | The command that installs what the checks need in a new worktree. `detect` uses the lockfile's, `none` runs nothing |
| `format` | `detect` | The command `wl check --for` runs before the checks, so a commit hook has nothing left to reformat: `detect` uses the package `format` script, `none` runs nothing. It lists the files it changed; `wl doctor --all` shows it |
| `worktree-links` | `none` | Ignored files to link, never copy, into a new worktree, such as `.env`, separated by spaces. Only paths git ignores are linked |
| `turn-env` | `none` | The names of the variables that [a turn without you and its checks](../guides/isolation.md#choose-what-a-turn-receives-from-your-environment) also receive, separated by commas, as in `DATABASE_URL,STORYBOOK_*`. It can also be a personal setting, with `--user` |
| `test-paths` | The usual names: a folder such as `test`, `tests`, `spec` or `__tests__`, or a name such as `*.test.*`, `*_test.*`, `test_*.*` or `*Test.*` | Comma-separated repository-relative test file glob patterns for sensitivity trials, or `none` when the project has no files for its tests |
| `check-files` | `none` | Files that [decide whether a change passes](evidence.md#when-a-change-alters-its-own-checks) and that no command of a check names, as comma-separated paths or patterns, such as `ci/**,rules/**` |
| `rewritten-files` | `none` | Files that a check [writes differently each time](evidence.md#what-passed-is-what-is-committed), as comma-separated paths or patterns, such as `reports/**`. A change in them does not run the checks again |
| `test-report` | `none` | The files where the checks write a report in the JUnit format, separated by commas. They can be patterns, such as `reports/*.xml` |
| `test-format` | `detect` | How a line of the checks says that a test passed or failed, as in `passed=DONE {name} in {any};failed=BROKEN {name}` |
| `app-start` | Unset | The command that serves the app on `$PORT` for criteria checked by app command, such as `./serve`. `wl doctor --all` shows it |
| `app-ready` | `/` | What answers once the app is ready: paths under its address, or loopback URLs of other services it starts, separated by spaces |
| `app-timeout` | `60` | Seconds to wait for `app-ready`, from 1 to 600 |
| `test-sensitivity` | `required` | `required` needs sensitive proof for test-backed fixes and features, and fails new insensitive tests; `reported` records it without failing the attempt; `off` skips the trial |
| `chain` | `on` | Whether the loop goes on in the same turn between decisions. A slice approval leads to its build, an initiative approval or revision to a ready slice or rollout, and a pending deployment to `wl learn`, which waits for it. `off` leaves the next command with the person |
| `site` | Unset | The production HTTP or HTTPS origin to replace when rehearsing Success checks |
| `preview-header` | `none` | `"<Header-Name>:<ENV_VAR>"`: the header a rehearsal adds to reach a protected preview, its value read from that variable. `wl doctor` says whether the variable is set |

When `site` is set, `wl discover start`, `wl frame start` and `wl plan start` print `Site: <origin>`
and include `site` in JSON. Research uses it to check what the project serves in production, and
the plan uses it for Success commands.

The approvals levels:

- `spec-and-result`: the person approves the spec, and the result before the commit.
- `spec`: once the spec is approved, the build commits and opens the pull request on its own,
  provided the checks and every automatic criterion passed.
- `none`: plan, build and pull request in one go. The pull request always opens as a draft, so a
  person still reviews before anything merges.

`chain` never moves a decision point: approving a spec or an initiative, merging, and deciding
after release stay with the person, and the approvals level still decides where a build stops.

Guarantees are not settings: the commit holds exactly the tree that passed, the base is checked
first, the repository's commit hooks run, and every step is recorded.

## Who a setting applies to

| Command | Who gets it |
| --- | --- |
| `wl config set <key> <value>` | You, in this repository |
| `wl config set <key> <value> --shared` | Everyone, once you commit `.wholeloop/config.json` |
| `wl config set <key> <value> --user` | You, in every repository |

When the repository already has `.wholeloop/config.json`, the first form writes there too, so a
team's settings stay together. A shared setting wins over yours for the repository, and that one
over yours for every repository. `wl config show` names the source of each one. To keep a file that
nobody committed as your own settings, run `wl config personal`.

<!-- navigation: npm run docs writes it -->

---

[← Commands](commands.md) · [All the pages](../README.md) · [Checks →](checks.md)
