# Autonomy

A [policy](philosophy.md#policy) is a personal grant of particular [decision points](philosophy.md#decision-point)
within defined limits, up to an [endpoint](philosophy.md#endpoint). It is scoped to one repository
and expires. The [loop](loop.md) remains available under the repository's supervised approval settings.
See the [command reference](commands.md) for the exact usage of `wl policy`, `wl run` and `wl factory`.

## Autonomy

Grant a repository policy from your terminal or after answering in the current client session.
It belongs to your per-user store and expires after seven days by default, with a maximum of
thirty. `wl policy show` shows its rules, limits and usage. `wl policy extend --expires 7` renews
it with your consent, and `wl policy revoke` ends it at the next decision.

```sh
wl policy grant --preset overnight --until draft --points spec,result --kinds fix --paths src,test
wl policy show
wl policy report --since 2026-01-01
```

The named points are `spec`, `result`, `ready` and `integrate`. The available endpoints are
`planned`, `built`, `draft`, `ready` and `integrated`. The last needs `--integration <branch>`
and the branch must differ from the default. Choose each point explicitly. The `overnight`
and `week` presets fill the limits. Without a preset, recorded costs can supply twice the
median tokens and time for a change of the allowed kind. Supply `--tokens <run,day>` and
`--hours <run,day>` to choose both, and `--runs` for the daily intake. `--attempts` limits the
build's checks and `--max-diff` counts added and deleted lines. Paths are repository-relative
files or directory prefixes, with `.` for the repository. Use `--forbid` to exclude paths.
A repository can require the person's approval or add `Policy forbidden paths` in its guide
with a backticked list of paths. `wl rules` and `wl doctor` show those restrictions.

`wl plan approve --by policy` requires a checked spec that preserves the written criteria of
its authorized tracker item word for word. `wl plan check` names the ones that changed or are
missing, so they can be restored first, and the refusal names them too. An answer goes in the
Context, or in a criterion of its own next to the original.

If the spec changed after its last check, the approval of the policy checks it again first. Only a
person has to see the text again, because they approve what they read.

When the item has a Measurement plan, the spec keeps that table and its `Checkpoints:` line too. Only a
baseline can change, because a plan can read the one that the item did not know. Without the table
nothing would read the numbers after the release, and a policy that covers `learn` could not decide.
For the same reason, the spec adds no Success line for you to check when the item did not ask for it.

It also refuses a criterion `checked by the person` that the item does not ask for, because nobody is there to look. Prove
it with a test, a command or the running app. When only you can judge it, write it that way in the item, or answer the plan
that asks you.

Once the review of such a result has passed, the run stops and names what is left for you, with the command for each one:

```text
Waiting for your answer or decision
  search-titles   Look at this, and say if it is met: The box is above the list
                  Next: wl confirm search-titles "The box is above the list — checked by the person" --note "<what you saw>" (with --not-met when it is not)
```

After the last one, `wl factory --watch` goes on at its next pass, and a run of your own goes on with `wl run <slug>`. What
you confirm counts for the files you saw. When they change, `wl` asks again. With `--not-met` the run stops with your note,
and your answer says what to change. That answer never approves the same files.

A PRD, frame, release, rollout, learn decision and manual evidence stay with the person. For a
build, `wl policy review <slug>` records the person's review on the checked tree. Use
`--finding "<open finding>"` to keep a finding open. `wl build commit --by policy` and
`wl pr --ready --by policy` require passing checks and a clear review of that exact tree. That review is yours, unless
you grant the policy with [`--review angles`](#go-to-ready-with-nobody-there).
In a turn that `wl` started, a decision that you did not answer and that the policy covers is the policy's, also when
the model leaves `--by policy` out. It is never recorded as yours.
Status, the pull request and `wl policy report` identify the policy and its evidence. To replace
its recorded decision, use `wl policy override <slug> <point> --note "<why>"`.

Only your explicit `--comment` grant can allow one tracker comment per item at its stop.

### What counts as your decision

`wl` records a decision as yours only from a place where you can have made it. It is the same for every one of them: a
spec, a frame, a release, a rollout, a criterion that you look at, what is published, a goal, an accepted review and a
policy.

| Where the command runs | What `wl` does |
| --- | --- |
| The session of a client | Reads in its records whether you answered |
| A terminal, with no client among the programs that started it | It is yours |
| A client started it, and `wl` finds no session | Refuses |
| There is no terminal to ask in, as in a script or a scheduled task | Refuses |

```text
$ wl policy grant --until merged --points spec,result,ready,merge </dev/null
Nobody could be asked here, so nothing was granted.
Next: run it in your own terminal, or answer in the session of your client.
```

- **A policy is always asked.** In your terminal, `wl policy grant`, `wl policy extend` and a `wl setup` that lets `wl` work
  alone show what they give and wait for your yes. An empty answer gives nothing.
- **Taking away needs nobody.** `wl policy revoke` and `wl factory stop` work from anywhere, because they only make it safer.
- **Name the clients that `wl` does not know.** `wl config set agent-programs <name>,<name>` takes the names of programs as
  `ps -o comm` shows them. What they start is never yours. It is a personal setting, and only you can take a name off it.
- **`approvals none` and a policy decide as before,** because nothing that they decide is recorded as yours.
- **`wl doctor` says it** for the place where you run it, as in `decisions  yours, because this is your own terminal.`

This is against mistakes and silent guesses. It does not stop a program that wants to pass for you: one with your
permissions can open a terminal and type in it, or write the records by itself. Against a program that you do not trust, use
[an environment whose limits hold](#require-an-environment-whose-limits-hold), with `--isolated`.

### Try a grant before giving it

A trial does not prove that your real services behave like the invented ones, or that a model works well. It shows what a
grant does with your settings, on this machine and with this version of `wl`, in the moments that a real project only meets
by accident.

`wl policy rehearse` takes the options of `wl policy grant`. Without any, it tries the policy that you have:

```text
$ wl policy rehearse --until exposed --points spec,result,ready,merge,release,expose --review angles --expose search=50 --read
An invented project, with your settings. Nothing of yours is changed.

  A task from the queue to the end of the grant          one draft, merged once
  The plan leaves out something that the task asks for   stopped, nothing published
  The task is closed during the build                    stopped, nothing published
  The grant is revoked during a turn                     stopped, nothing published
  Somebody that you do not trust writes the task         not started, and you would be told
  The answer to the draft is lost                        one draft
  The task asks for more after the draft                 it stayed a draft
  It is given to somebody else before the merge          stopped, nothing merged
  wl is killed after the merge, before it is recorded    merged once, and recorded
  The checks of the pull request fail                    nothing went further than the draft
  Another check comes after the first ones, and fails    nothing merged
  The main branch fails some time after the merge        you would be told
  The deployment of a merge ends well                    its release was recorded
  The deployment of a merge fails                        no release recorded, and you would be told
  The numbers of a rollout are good                      it went to 50%, and no further
  A person lowers the flag just before a step            left where the person put it
  A number cannot be read                                the flag stayed, and you would be told

Your own commands, only to read:
  tasks.queue  answered, 3 tasks
  tasks.item   answered, task 41 is open
  flag.search  answered, 10%

Your own commands that change something, as they would run. None of them ran:
  flag.search  flags set search --percent 50 --only-from 10

17 of 17 as it should. 30 s, no model used.
```

- **What is yours:** the settings that say how much is asked of a change and what stays with you, the angles that you wrote,
  the limits of the grant and `wl` itself. The processes are real, and so are the interruptions.
- **What is invented:** the project, the code host, the queue, the flag, the numbers and the model, which a script plays. They
  live in a folder that goes away at the end, with a home and records of their own, so nothing of yours can be reached.
- **What is tried:** only what the grant includes. A grant that ends at a draft does not try a merge. A small limit is
  raised to what the invented change needs, and what no invented project has is listed under `Not tried`.
- **How it is judged:** by what the invented services were asked to do. A release and the decision about its numbers reach no
  service, so those two are read from the records.
- **Your own commands:** the ones that only read run once, after you say yes or with `--read`. They get the variables that
  the policy would give them. The ones that change something are shown and never run.

When something is not as it should, the exit code is 1, and it says what was expected, what happened and which point to leave
out of the grant until it is corrected. A command of yours that gives no answer counts as well.

The result is kept with the grant, the settings and the version that it is about. `wl policy show` says `Tried today, 17 of 17
as it should`, or which of the three changed since then. Dates, tokens, time and runs do not count as a change of the grant.

A team can ask for it. With this setting, a grant that goes further than a draft is refused until a trial of the same grant,
settings and version ended well:

```sh
wl config set policy-rehearsal require --shared
```

A policy that you already gave goes on when one of them changes, and you hear about it once.

### Run while away

Use `wl run <slug>` to continue a change, or `wl run --idea "<text>" --type fix` to
start one. Set `run-client` and `run-model` with `wl config set`, or select them for
one run with `--client` and `--model`. Add `--user` to keep a setting for every repository. The
plan and the build can use [different models](#choose-a-model-for-each-step). Headless plans and builds use their own worktree. The turn reads its spec and tracker item at relative paths in that checkout, with the main work folder synchronized by `wl`. A
planned endpoint requires an approved spec and a built endpoint requires a checked
commit. With an initiative, the run selects a slice whose prerequisites are recorded. When the
initiative has [scopes](loop.md#releasing-an-initiative-in-parts), it goes on with another one
while a slice waits for you. If two slices wait for an answer, name the slice in your reply.
A policy never approves a PRD, its scopes or a rollout step.

Each [headless turn](philosophy.md#headless-turn) works on one step. The run reads its records to choose the next step.
It stops at the endpoint, on a refusal or a question, when a limit is reached, or
when the client fails or times out. The report lists each step, the recorded
decisions with their evidence, wall time, first-reply input tokens when recorded, and output tokens. `wl doctor <client>` shows the sample plan prompt and skill sizes and flags obsolete `wl-` skills. Headless skill permissions list the shipped names. `wl status`
shows the active or stopped [run](philosophy.md#run). When the client recorded no usage for a turn, the turn counts all the tokens it was allowed,
and the report says so. A client whose records `wl` cannot read leaves the cost unavailable, which
stops further work.

Only the plan and the build use a model. `wl` opens, updates and marks ready the pull request by
itself, under the same policy and with the same checks, because nothing is left to decide at that
point. The report shows the step with its time and 0 output tokens.

Only plain `wl` commands run in the shell of a headless turn, and the client refuses the rest. What
happens next depends on what was refused:

| Refused | What the run does |
| --- | --- |
| A look at the repository: `ls`, `find`, `tree`, `pwd`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `echo`, or `git` with `status`, `log`, `diff`, `show`, `ls-files`, `ls-tree`, `rev-parse`, `blame`, `grep` or `branch --show-current`, or `command -v`, `which` or `type` with a name. Also a filter that only prints: `printf`, `cut`, `tr`, `jq`, `sort`, `uniq`, and the plain forms of `sed` and `awk`. Alone, chained with each other or chained with `wl` | The turn goes on, and the model reads the files with its own tools |
| A project check: the exact text of a check that `wl check` runs, or of a command that a criterion of the approved spec names. Alone, or chained with looks and with `wl`, as in `npm test 2>&1 \| tail -20` | The turn goes on, and the model runs `wl check` |
| A start of the app: the exact text of the `app-start` setting, with values for environment variables before it or without them, as in `PORT=3117 npm start`. Alone, or chained as a check can be | The turn goes on. `wl check` starts the app for the criteria that need it |
| A commit of its own: `git add` or `git commit`, also with a message of several lines. Alone, or chained with each other and with the ones above | The turn goes on. Only `wl` commits, with what passed the checks |
| A script that the model wrote in the command, when [nobody answers its questions](#when-nobody-will-answer): code after an option such as `-c`, `-e` or `--eval`, as the program of `awk` or `sed`, or in a heredoc, in any language. Alone, or chained with the ones above | The turn goes on without it |
| A fifth look, check, start, commit or script in the same turn, or a look after which the model ends its turn with nothing recorded | One more turn, which repeats the instructions with the rule |
| A project check in a build, after which the model ends its turn without having run `wl check` | One more turn, which names `wl check --for <slug>` |
| A start of the app in a build, after which the model ends its turn without a commit | One more turn, which names `wl check --for <slug>` |
| A commit in a build, after which the model ends its turn without a commit of `wl` | One more turn, which names `wl check --for <slug>`, or `wl build finish <slug>` when those files already passed |
| A script, after which the model ends its turn without the result of the step | One more turn, which says to go on without it |
| Any other chain around a `wl` command | One more turn, which repeats the instructions with the rule |
| A read or a search of files outside the checkout of the step, before the step has its result | One more turn, which repeats the instructions with the rule |
| Any read or search of files, once the step has its result | The run goes on, and the report, `wl log` and `wl status` name it |
| Anything else, such as `git push`, `git reset`, a commit with `--amend` or `--no-verify`, a command that only begins like a check, any other server, a start chained with `curl` or `kill`, a script in any other run, a script that names Git, writes its output to a file, edits files in place or runs on another machine, an edit outside the allowed paths, or a look that writes to a file or runs something, as `git grep -O` does | The run stops for you |

A refused command never runs, and the client's permissions stay the same. Only `wl check` records a
result. For npm, pnpm and yarn, `npm test` and `npm run test` are the same check. The extra turn is given
once for each step, and a second refusal of that kind stops the run. So does any refusal by `wl`
itself. If the refused turn was using your answer, the extra turn receives it again, as long as the
step you answered has not changed. A turn that had finished its step is not repeated. Every turn
counts towards the limits, and the report shows what was refused.

The grant says how many items a day it is enough for, and each step says [what it usually costs](loop.md#what-a-step-usually-costs) before it starts.

The grant and show reports name repository approval rules that narrow a grant, and the practical endpoint. Repository settings take precedence over personal settings. A ready endpoint requires a clear recorded review, yours or [the one by angles that you granted](#go-to-ready-with-nobody-there). If a checked draft has an open `wl policy review <slug> --finding "<finding>"`, resume with `wl run <slug>` to rework the same branch within the remaining policy attempts.
`wl pr <slug> --status` reads CI and the review comments of the published head. A run can rework
a failed check or a placed review finding from the person’s terminal or under a policy covering
the result point. The same attempt limit covers the original build and all follow-ups. Questions
and comments without a safe file location stop for the person. The factory does this on its own,
as [Get a draft to green](#get-a-draft-to-green) explains.

Answer a stopped plan or build from your own terminal with `wl run <slug> --reply "<answer>"`.
The reply resumes the native session and is checked against the spec or checked
result it was asked about. Use `wl run <slug>` again after resolving a stop that
does not need a reply. For a ready decision, review the named committed tree and reply `approve` from your terminal, or record the finding with `wl policy review`.

A run that stops for the approval of a spec shows what you would approve: its file, goal and criteria. When the
last check of the spec found problems, the run names them and says that there is nothing to approve yet. Your
answer can still say how to correct it. It never approves a text that you had not been shown, so the run asks
once more when the spec is ready.

### Choose what a turn receives from your environment

A terminal often holds the tokens of its owner: a registry, a cloud account, a code host. A turn that runs without you
does not receive them, and neither does the code that its checks run. They receive a list:

| Who | What it receives |
| --- | --- |
| The turn of the client | What any program needs, the sign-in of that client, where each client keeps its records, and the names in `turn-env` |
| The checks, the setup, the app, the commit hooks and the command of a goal | The same without the sign-in of the client |
| `wl` itself, when it publishes, reads the queue and the signals, or tells you something | Everything, because no model works there |

What any program needs is `PATH`, `HOME`, the user, the language, the time zone, the temporary folder, the folders where
version managers and package managers keep their tools, the names for Git commits, and `WHOLELOOP_*`. A proxy is also in
the list, unless its address has a password.

If the checks need another one, name it. Only the name is kept, never its value:

```sh
wl config set turn-env DATABASE_URL,STORYBOOK_*
wl policy grant --until draft
```

The grant shows the names that a turn will receive, and those that look like a credential and stay out:

```text
Variables of a turn and its checks: DATABASE_URL, HOME, LANG, PATH, SHELL, TMPDIR, USER.
Only the client also receives OPENCODE_API_KEY.
They look like credentials and stay out: REGISTRY_TOKEN. If the checks need one, run wl config set turn-env <name> and grant again.
```

- **The grant keeps the names,** so a change cannot add one for itself. After you change `turn-env`, grant again.
- **A missing one is said as such.** When the base passes its checks with every variable and fails with the list, the
  factory takes nothing new. It says which names the project mentions and stay out.
- **`wl doctor` names** what is in `turn-env` and is not set.
- **A key of the client in `turn-env` also reaches the checks.** Leave it out: `wl` already gives it to the client.
- **Signing a commit with an agent** needs its socket. Add `SSH_AUTH_SOCK` if your commits are signed that way.
- **A server of tools that your client starts** can also need a variable of its own. Add its name.
- **A grant from before the list** still passes every variable, and `wl policy show` says so.

This limits variables, not files. A turn still runs as your user, so it can read what you can read. To limit the files and
the network too, [give the turns an environment of their own](extending.md#turns-in-another-environment).

### Require an environment whose limits hold

With an [environment for the turns](extending.md#turns-in-another-environment), a grant can require it:

```text
$ wl policy grant --points spec,result --isolated
Environment: agent-docker, tried just now
  files outside the worktree   out of reach
  records of wl                out of reach
  variables                    6 passed, 23 left out
  other addresses              out of reach
  service of the model         answers
Checks: container-docker, tried just now
  files outside the worktree   out of reach
  sign-in of the client        out of reach
  network                      out of reach
```

`wl` does not believe the binding. It runs a small program of its own inside, which tries to leave: it looks for a file, a
variable and an address that `wl` left outside for this, and asks `example.com`, which exists to be asked. No model works,
and none of your values is used. If something gets through, the grant is refused and names it.

- **It is tried again** before the next turn when a binding, its image or a client changes. A factory also tries it once
  a day, before it takes new work.
- **If a limit stops holding,** no turn starts. The factory takes nothing new, tells you, and goes on by itself once it holds.
- **`wl doctor`** shows a limit that did not hold, and `wl doctor --all` the date of the last trial.
- **It works in both ways.** A person who approves each step can require it too.

| What | On this machine | In an environment that passed |
| --- | --- | --- |
| Your files, keys and other projects | A turn can read what you can | Out of reach |
| The records, the policy and the queue of `wl` | Protected by the permissions of the client | Out of reach |
| Variables | Only the names of the list | Only the names of the list |
| The network | Whole | The addresses that you named |
| The checks of the change | Run as you, without the sign-in of the client | Without your files, your sign-in and the network |
| The checkout of the run, and the history of the repository | Can be read | Can be read |
| What the turn sends to the service of its model | Everything that it reads | Everything that it reads |
| Your own sessions, the research, and what you run in that checkout | On this machine | On this machine |

The trial shows that these doors are closed today. It does not prove that Docker, or any other program that makes the
walls, has no defects.

Without `--isolated` a policy works as before, and the grant says in one line where the turns run.

### Choose a model for each step

A spec needs judgement and a wide view of the repository. A build follows an approved spec, and
`wl` checks its result with the project's own commands. So a large model can plan and a smaller
one, for example on your own hardware, can build:

```sh
wl config set run-client opencode --user
wl config set plan-model example/large --user
wl config set build-model local/small --user
```

`plan-client` and `build-client` choose another client for a step. The build includes the
follow-up of a review finding or a failed check. For each step, the first of these that names a
client or a model decides:

1. `--client` and `--model`, which cover every step of the run.
2. The settings of the step, such as `plan-model`. A build looks first at those of its
   [level](#choose-the-model-by-how-difficult-the-task-is).
3. `run-client` and `run-model`.
4. The client you are in, or the default client, with its own default model.

At each level the repository's settings come before yours. A model is used only with the client it
was chosen for: when a step changes the client and names no model, it uses the default of that
client. `wl config show` and `wl doctor --all` tell what each step would use and which setting decides it.

A run keeps the choice it started with, so changing a setting does not affect work in progress. Use
`wl run <slug> --model <id>` to change it for a stopped run. An answer goes back to the client and
model that asked. A run does not start while the client of a later step is missing. Only the client
knows which models exist, so an unknown one stops the run at its step with the client's error.

The reports and `wl cost` add up the tokens of each model. All of them count the same towards the
policy, and the checks and approvals do not depend on the model.

### Choose a guide for each model

A guide tells the model how to do a step well. `wl` comes with one, `standard`, and every model reads it unless you
[choose another](loop.md#choose-the-guide-that-each-model-reads). Keep it to start with, also with a small model.

A shorter guide and a longer one were measured against it, with four tasks and checks that the model did not see. Neither did
better, so `wl` does not come with them:

| Guide | Model | Finished | Hidden checks | Tokens read |
| --- | --- | --- | --- | --- |
| Short, at most 50 lines | Small | 0 of 8 | 8 of 36 | 1.3M |
| `standard` | Small | 6 of 8 | 23 of 36 | 3.4M |
| Detailed, with worked examples | Large | 7 of 8 | 28 of 36 | 4.4M |
| `standard` | Large | 8 of 8 | 32 of 36 | 3.7M |

The short guide read less only because its runs stopped early. [The report](../measure/guides/results.md) has every run and
what limits the result.

Write a guide of your own when your team builds in a way that the repository does not say. Start it with `extends: standard`, so it
adds to what was measured. Then compare a few tasks: `wl cost <slug>` names the guide of each step, with its tokens.

### Choose the model by how difficult the task is

Renaming a label and changing how payments are retried need different models. Say once which one
builds each level:

```sh
wl config set build-model example/medium --user
wl config set build-easy-client opencode --user
wl config set build-easy-model local/small --user
wl config set build-hard-client claude --user
wl config set build-hard-model example/large --user
```

| Level | What it means |
| --- | --- |
| `easy` | One known place to change, a pattern the repository already has, and criteria that a test proves |
| `normal` | The rest, and every spec that says nothing |
| `hard` | Several parts that must agree, data that changes shape, concurrency, security or money, or a design with more than one reasonable answer |

The plan proposes the level in the spec, with `difficulty: hard` in the front matter and the reason
in a line such as `Why hard: two services must agree on the retry`. A slice of a PRD says it as
`(feat, hard)` and passes it to its spec, which can correct it. `wl plan check` shows the level, the
reason and the model that would build, so you see them before you approve. Change the line to change
the choice. After the approval, another level needs a new approval, like any other change.

- The settings of a level go before `build-client` and `build-model` in the order above. `--client`
  and `--model` still go before all of them.
- `build-easy-model` alone uses the client of the build. Without any of the four settings, the level
  is only information and nothing changes.
- `wl run` and `wl factory` follow the level. With `--parallel`, each slice goes to its own client.
- In a session, the client is already chosen. When your settings build the level with another one,
  `wl plan approve` says so and offers `wl run <slug>`.

**When a task was harder than it looked.** A build that fails its checks twice goes on with the model
of the next level, when that is another one. It uses the attempts, tokens and time that are left, and
never adds any. The new model starts its own conversation with the approved spec, the change so far
and the last failure. A run moves up once. A refused command, a question for you or an error of the
client does not move it. The report, `wl log`, `wl cost` and the pull request say so:
`Built by local/small, then by example/medium after 2 attempts.` To keep every build where it
started, use `wl config set escalate off --user`.

**Whether it works.** `wl cost --by difficulty` shows how the builds of each level went with each
model: how many passed at the first attempt, how many moved up, their tokens and their time. It says
when there are too few builds to tell, and leaves out those that stopped before their first attempt.
Once five builds of a level are recorded and most of them moved
up, `wl lessons` proposes another model for it. It changes no setting.

### Review the build with another model

The checks prove what they test. Before the pull request opens, a second model can read the committed
change against the approved spec and the answers you gave during the run, and look for what the
checks miss: inputs that no test tries, changes nobody asked for, copied logic, avoidable cost. It is
off by default:

```sh
wl config set run-review on --user
wl config set review-model example/other --user
```

`review-client` and `review-model` are chosen in the same order as those of the other steps. Without
them the review uses `run-client` and `run-model`, so `wl config show` says when the same model
builds and reviews. The review runs in its own conversation. It cannot edit files, run checks,
commit or publish, and the commit does not change.

1. With no findings, the run goes on to its draft.
2. With findings, the build gets one follow-up. For each finding it changes the code, or answers why
   the code stays with `wl build answer <slug> <finding> "<reason>"`. A change is checked and
   committed like any other.
3. A second and last review reads only what changed since the first one, with the earlier findings and
   the answers. The draft then opens, and what is still open is listed in the reports of `wl run` and
   the factory.

The follow-up counts as an attempt. When the policy leaves none, the findings stay open and the draft
opens with them listed.

This single review is advice. A clear one is never your approval: it does not authorize the result, `ready`
or an integration, and it does not replace `wl policy review`. Its findings are not posted anywhere.

When a review cannot finish, the run stops with its commit in place. `wl run <slug>` repeats only the
review. To go on without one, run `wl config set run-review off` and then `wl run <slug>`. This also
turns it on or off for work in progress, while the client and model stay as they were at the start.

A review costs at least one more turn per build, and up to three more when it finds something: the
follow-up and the second review. Those tokens and seconds count towards the policy. The reports and
`wl cost` show the reviews apart from the build, also when both use the same model.

### Review the build from several angles

`angles` replaces the single reviewer with [one for each question](loop.md#review-from-several-angles), at the same
time, and a second look at what they find:

```sh
wl config set run-review angles --user
```

The steps above stay the same: what survives the second look goes back to the build once, the angles that found it
look again, and the draft opens with a score for each angle and what is still open. It is still advice, and it needs
nobody at the keyboard. Every turn counts towards the policy, and none starts once the policy has nothing left. When an
angle gives no answer, the run stops with its commit in place, and `wl run <slug>` asks only that one.

With four angles, a build without findings costs four turns, and up to four more for the second look. For small changes
`on` can be enough: [a measurement](loop.md#review-from-several-angles) found the same defects with both.

### Hold an unattended build back

With [a minimum for the review](loop.md#hold-a-build-back-until-its-review-is-good-enough), a run corrects its own work
until it is good enough, with nobody at the keyboard:

```sh
wl config set review-minimum 10 --user
```

1. The build ends its turn once the checks pass, and `wl` starts the reviewers. Nothing is committed yet.
2. When an angle is below the minimum, the build goes on in the conversation that it had. It corrects each finding or
   answers it, the checks run again, and so does the review.
3. When every angle reaches the minimum, the run commits, opens the pull request and goes on to the endpoint of its
   policy. With `spec-and-result`, it waits for your approval first.

This review comes before the commit and takes the place of `run-review`, which does nothing in a build with a minimum. Each
correction is an attempt of the policy, and every turn counts towards its tokens and time. `wl policy grant` says so when
the attempts are fewer than the rounds.

A build that does not get there is parked with its open findings. `notify.person` tells you once, and the factory goes on
with the next item. It takes the build up again after you give it more rounds or accept what is open. `wl answer` cannot do
that, because words alone do not say which of them you mean. A finding that needs a file outside the paths of your policy
ends there too, because the build can only answer it. When an angle gives no answer, no round is used, and
`wl run <slug>` asks only that one. A model or a policy can never accept what is open or lower the minimum.

### Review the spec before the build

The build does exactly what its spec says, so a mistake there reaches the pull request. With
[a minimum for the spec](loop.md#review-a-spec-before-you-approve-it), a run also corrects its plan before anybody
approves it:

```sh
wl config set plan-minimum 10 --user
```

The plan ends its turn once `wl plan check` passes, `wl` starts the readers, and the plan corrects what they found in the
conversation that it had. A policy that covers the spec then approves it, under the same conditions as without a review.

A question that only you can answer stops the run at once, with the question in its notification. `wl answer` puts your
words in the text, and the review reads it again before anything is approved. A spec that uses its `plan-rounds` is
parked, and the factory goes on with the next item.

### When nobody will answer

You can say beforehand that the model settles the questions of a plan, for a queue that has to go on without you:

```sh
wl policy grant --until draft --points spec,result --review angles --questions model
```

A question of the review then goes back to the plan. It takes the answer that loses nothing and is the easiest to undo, and
writes it under Assumptions, where the next review reads it:

```text
- Decided without the person: Will the file be opened in a spreadsheet program? It starts with a byte-order mark, because every program reads it and some need it.
```

The pull request lists these lines under **Decided without the person**, so you can change a choice before you merge. They are
never recorded as your answer. A plan or a build that ends its turn with a question gets one more turn, and stops for you if
it asks again. A script that the client refuses does not stop the run either: see
[what a refusal does](#run-while-away).

The review of a build can also find something that the approved spec does not let anybody correct. The build then says what
the spec has to decide, instead of defending its code:

```sh
wl build answer export-titles 1 --spec "It says that titles are exported as written, and one can run as a formula."
```

With this grant and a [minimum for the build](loop.md#hold-a-build-back-until-its-review-is-good-enough), the plan is opened again for
that finding. It corrects the spec, keeps the criteria of the task word for word and writes what it decided. The spec passes
its check, its review and its approval once more, and the build goes on in the same branch. The pull request says that the
spec changed during the build, and why. This happens once for each build. The second time, in a build
whose pull request is already open, and always without the grant, the run stops and shows you the finding and the reason. Answer with `wl run <slug> --reply "<answer>"` to stay with the spec, or
change it and approve it yourself.

What the task has under Open questions still waits for you, because you wrote that it is yours to decide. Without
`--questions model` every question waits, and no setting or preset turns it on.

### Tasks without acceptance criteria

A policy approves only criteria that you wrote. For a task without any, `queue-incomplete` says what happens:

```sh
wl config set queue-incomplete propose
```

| Value | What happens |
| --- | --- |
| `skip` | The task stays in the queue, and `wl factory next` names it |
| `ask` | The run starts, and stops until you give the criteria. This is the default |
| `propose` | `wl` reads the task and the code, and proposes the criteria |

A proposal is a question for you, in `wl status` and in your notification:

```text
export-titles  Are these the criteria of “Titles have double spaces in the export”?
    - A title with repeated spaces is exported with one
    - The other columns do not change
    Assumed: a tab counts as a space
    Not clear: should it also change the titles already stored?
    Next: wl answer export-titles "<your answer, and what to change>".
```

- A plain `yes` accepts the criteria as they are, and the spec with what it assumes. When the proposal has a question, your
  words are the answer to it.
- Anything else corrects them, and `wl` shows you the result before it builds.
- `no` refuses them. Then say what to change, or write the criteria in the task and drop the run, so that the task is
  taken again. A dropped task whose text did not change is not proposed twice.

To go on without you, let the policy accept them:

```sh
wl config set plan-minimum 10 --user
wl policy grant --until draft --points spec,result --criteria proposed
```

The grant needs a [minimum for the spec](#review-the-spec-before-the-build) and keeps the angles that you saw. Every angle
has to reach it, and the review knows that the criteria are a proposal: one that the task does not ask for is a finding.
A question still waits for you, unless you also granted `--questions model`.

The front matter of the spec, the pull request, `wl status <slug>` and the report say that `wl` proposed the criteria, and
whether you or a policy accepted them. With `--comment`, the single comment of the task has them too. `wl` never edits
the text of a task, and never adds to the criteria of one that has its own.

### Go to ready with nobody there

A draft is where an unattended run usually ends, because `ready` and an integration branch need your review of those
exact files. You can grant a policy that counts the review by angles instead:

```sh
wl config set review-minimum 10 --user
wl policy grant --until ready --points spec,result,ready --review angles --kinds fix --paths src,test
```

```text
A review by angles counts for result and ready: 4 angles, minimum 10.
Nobody reads a change before it is ready. Merging it is yours.
```

This is the whole path of an item with `wl factory --watch`:

| Step | Who decides | What it needs |
| --- | --- | --- |
| Take the item from the queue | The policy | An item with the label of the queue, and allowance left |
| Approve the spec | The policy, `spec` | The criteria of the item, word for word |
| Build | `wl check` | Every check and criterion passed |
| Review | The angles | [The minimum](#hold-an-unattended-build-back) on exactly those files |
| Commit | The policy, `result` | The two above |
| Open the draft | The policy | Paths and size inside the grant |
| Mark it ready | The policy, `ready` | The checks of the host ended and passed, and nothing was asked |
| Advance the integration branch, with `--until integrated` | The policy, `integrate` | A ready pull request on that branch |

The watch looks at the checks of the host at each pass, so no run stays open for them. With an integration branch it waits
for them, because the next item starts from this one. `wl run` waits for them too. Both wait for up to 30 minutes. A host that has not reported any check a minute after the push counts as one without checks.

**What does not count.** A review below the minimum, one that is not complete, or one of other files. If you accepted what a
review left open, that is your decision and not a review that passed, so the change waits for `wl policy review`. A finding
of yours on the same files always goes first.

**What you granted is kept.** The policy keeps the angles and the minimum that you saw. If one of them is lowered later, in
the repository or by you, the review stops counting until you grant the policy again, and `wl policy show` says so.
Raising them needs nothing.

**What stays with you.** Merging into the default branch, unless you [grant that too](#merge-with-nobody-there), a PRD, a [release or a step of a rollout](#release-and-widen-with-nobody-there), a message, the checks that
only a person can do, and the [decision after a release](#decide-what-its-numbers-already-say). Maintenance still ends at a draft. The repository can also ask for
a person with its approval rules or forbid paths, and that narrows any grant.

**What you can see.** The pull request, `wl status` and `wl policy report` name the policy and the scores, and say that no
person read the change. `wl policy override <slug> ready --note "<why>"` replaces the decision with yours.

Without `--review`, or with `--review person`, these points wait for your review.

#### A change that alters its own checks

When a change touches [what decides that it passes](loop.md#when-a-change-alters-its-own-checks), such as the script behind
a check, the policy does not commit it, mark it ready or merge it. It waits for you once, with the lines that say what
changed. `wl policy review <slug>` accepts those exact files, and the work goes on.

If you want nobody there for these changes either, say it in the grant:

```sh
wl policy grant --until ready --points spec,result,ready --review angles --check-changes
```

It needs `--review angles`, because the reviewers are told what changed and look at it. No preset includes it. The pull
request and `wl policy report` say that a policy accepted it.

### Checks from another model

With nobody there, nobody writes [checks that the builder does not see](loop.md#checks-that-the-builder-does-not-see). A
model that does not build the change can do it:

```text
$ wl config set reserve-model <model> --user
$ wl policy grant --until ready --points spec,result,ready --review angles --reserved --preview
…
Each change needs reserved checks: up to 3, written by <client> <model>, which does not build it.
  A second reader, <client> <other model>, takes away the ones that the task does not ask for.
  The builder only learns the rule that failed.
  They are two more turns. Usually: not enough to compare yet (no changes with these models, and it takes 5).
  The builder could look for them when its turns run on this machine. Grant with --isolated to keep it away from them.
```

They are written once the spec is approved and before the build starts.

| What happens | With `--reserved` | Without it, once `reserve-model` or `reserve-client` is set |
| --- | --- | --- |
| The checks passed | The policy decides, and its evidence says that a model wrote them and no person read them | The same |
| None is left for a task | The task waits for you once, and nothing is built. Write one yourself, or grant the policy without the option | The build goes on, and the pull request says that there are none |
| The model could also build | The grant is refused, and it says what to change. `wl` compares the names of the models, so name both when they use the same client | It is allowed, and the pull request says it |
| A client or your project could not answer | The task waits, and is tried again as after any other problem of the project | The same |

`reserved-for normal,hard` leaves out the easy tasks. The grant keeps the difficulties that you saw. Your own reserved checks
count too, and then no model writes any. When you review a change yourself, your review is enough.

Both turns count in the limits of the policy, and `wl cost` shows them as a step of their own. No preset includes
`--reserved`.

### Merge with nobody there

A policy can also merge what it left ready. No preset includes it and `wl setup` does not offer it: you name the end and
the point, and you read what it needs before you give it.

```sh
wl policy grant --until merged --points spec,result,ready,merge --review angles --kinds fix --merges 3
```

```text
wl merges into main with nobody there, up to 3 changes a day.
  It needs   the 2 checks that the repository requires, passed on the exact commit
             a review from 4 angles, 8 or more in each
             its task still open, asking for the same
             a branch that has the last main
  It never   goes around a protected branch, or merges without a check
  It uses    squash
  After it   it waits for the pipeline of main. If that fails, it stops and prepares the way back
  To end it  wl policy revoke, or wl factory stop
Grant it? [y/N]
```

`--preview` shows the same and grants nothing. A client that asks for you has to show it first, and only your answer after
that gives the policy.

At each pass, the factory looks at the pull requests that it left ready, the oldest first, and merges at most one:

| What it asks | When it is not there |
| --- | --- |
| The checks that count ended and passed on the reviewed commit | It waits. A check that failed gets [a follow-up](#get-a-draft-to-green) |
| At least one check passed | It is yours. A policy never merges without one |
| The code host says which checks it requires, or the same finished list is there in two passes in a row | It waits, because a host lists some checks when others have ended. A workflow that began and has not listed its checks counts as one that has not ended |
| The branch has the last commits of the default branch | It brings them in and checks again, and reviews again when that changed the files of the change |
| The review reached its minimum on those files, and nothing is open | It is yours |
| Its task is still open and [asks for the same](#look-at-the-task-again-before-others-see-the-work) | It is yours, with what changed. If the task cannot be read now, it waits |
| It does not [alter its own checks](#a-change-that-alters-its-own-checks), or you allowed that | It is yours, with what it alters |
| The code host lets it merge: approvals, code owners, rules, no conflict | It is yours, and `wl` says which rule |
| The rules of the branch can be read | It waits and says so. Rules that cannot be read are never taken for no rules, and a grant with `merge` is refused until they can |
| The day has a merge left | It goes on the next day, in UTC |

The rules of the repository always win. `wl` never asks for the merge of an administrator, and never changes a
protection. It names the exact commit, so one that arrives in between is not merged. With a merge queue on GitHub or a
merge train on GitLab, the change takes its place there, and `wl` follows it.

**After the merge.** Nothing else merges until the pipeline of the default branch ends:

| What the pipeline says | What the factory does |
| --- | --- |
| It passes, or the branch has none | Goes on |
| It has not ended after `merge-wait` minutes, 60 by default | Tells you, and goes on waiting |
| It fails, and the commit before had passed | Takes nothing new, opens a draft that takes the change back, and tells you |
| It fails, and the commit before had not passed | Takes nothing new and tells you. It takes nothing back |

A check can still arrive after the others passed, such as the one of a deployment. So `wl` goes on looking at that commit for
`merge-watch` minutes, 60 by default, and a check that fails in that time is treated in the same way. The next merge and the
release do not wait for it. If the change was released already, its rollout stops where it is. After that time nobody
looks at that merge again, and `0` looks only once.

It goes on when the branch passes again, or when you say so with `wl factory start`. Merging the draft that goes back is
yours. With `--revert` in the grant, the policy merges it too, when its checks pass and it leaves exactly the files that
passed before.

**How it merges.** `merge-method` is `detect`, which uses what the code host has as the usual way, or `squash`, `merge` or
`rebase`. New work starts from what was merged. Your own checkout is never moved, so run `git pull` when you come back.

**What you can see.** A comment on the pull request, `wl status`, `wl view`, `wl factory report` and `wl policy report` say
which policy merged it and with what evidence, and that no person read the change. `wl release <slug>` records the merge
when you want to go on with the release, or [the policy does it](#release-and-widen-with-nobody-there).

**How to stop it.** `wl factory stop` ends the factory, and `wl policy revoke` takes the grant away. Both also stop a merge
that was not asked for yet: `wl` looks once more [just before each action](#the-last-look-before-each-action). A repository can forbid it for everybody, whatever a policy says:

```sh
wl config set policy-person merge --shared
```

This never covers a pull request that `wl` did not build, the proposals of maintenance and of signals, or a deployment.

### The last look before each action

Reading a code host, a tracker or a number takes time, and you can change your mind meanwhile. So `wl` reads the policy, the
decisions that you kept and the state of the factory again just before everything that others see: a merge, taking one back,
a release, a step of a flag, a card, a task and a comment. When one of them no longer allows it, nothing is done, and the next pass decides again from what is there.

Two things go on after `wl factory stop`: a flag goes back when its numbers say that there is harm, and work that was
active ends on its integration branch. The cards and the comments of that work wait, and the factory writes them when you start it again.

What is going to be done is written down first. If `wl` ends in the middle, the next pass looks at what the host has before
it asks again, so a merge, its comment and the change that takes it back happen once.

### Release and widen with nobody there

Two more points take a change from its merge to the people who use it. Each one is granted by its name too:

```sh
wl policy grant --until exposed --points spec,result,ready,merge,release,expose --review angles --expose search=50
```

`release` records the merge and its notes once the code host says that its deployment ended well. If the deployment
failed, or nobody reported one, the release is yours. With `--until released` a policy ends there. Leave `merge` out, and
the policy goes on after each merge that you do.

`expose` follows the [rollout](loop.md) of the plan that you approved. `wl` needs the command that reads the flag and the
one that changes it, with `{flag}` and `{percent}` where its name and the number go:

```sh
wl config bind flag.search command "flags read search" --change "flags set {flag} --percent {percent}"
```

The grant shows both commands and keeps them. `search=50` is the most that the policy may give, so the step to 100 is
yours unless you write `search=100`. Another flag, a higher number or another command needs a new grant.

The factory reads each rollout every `expose-interval` minutes, 15 by default:

| What it reads | What it does |
| --- | --- |
| Every number of the step is met, every guardrail holds and the time of the step has passed | Reads the flag once more, takes the next step, and reads the flag again. It counts only when the flag says the new percentage |
| A number is not met yet, or the time has not passed | Waits |
| A guardrail is crossed, or a condition to go back is met | Goes back at once to the last percentage that held, takes no more work, merges nothing and tells you |
| There is no data, a number or a check needs a person, or the flag says something that nobody recorded | Stays where it is, and tells you once |

A step lasts at least `expose-wait` hours, 24 by default. When the window of its numbers in the plan is longer, it lasts
that, because a number of seven days that is read on the second day still speaks of the step before.

**When you move the flag yourself, it stays where you left it.** The last thing before each change is a reading of the
flag. When it is not where the last recorded step left it, or it cannot be read, the policy changes nothing, tells
you once and goes on with the rest of the queue. After harm the factory also takes no more work. It takes the flag back from any
place above the last percentage that held, also when you raised it meanwhile, and it never raises it. After you hold it or go back with `wl rollout <slug>`, only you widen it again.

Between that reading and the change of another service there is always a moment. The reading makes it shorter, and only a
condition that the service itself checks removes it. Write `{from}` in the command, and `wl` puts there the percentage
that it read, so that the command can refuse when the flag is somewhere else. It says so with
[the code 3](extending.md#change-a-flag-only-from-where-it-was-read), and then `wl` leaves the flag there:

```sh
wl config bind flag.search command "flags read search" --change "flags set {flag} --percent {percent} --only-from {from}"
```

After an interruption, the first thing that it does is to read the flag, so a step that was already taken is not taken
again. One that was not taken is decided again with new numbers. After it went back, only you widen it again, with
`wl rollout <slug>`. The factory takes work again with `wl factory start`.

**Messages are never sent.** `wl factory report`, the summary and `wl rollout <slug>` have the draft for each audience.

**What you can see.** Each step keeps its numbers, where they came from and the policy that decided it, in `wl rollout
<slug>`, the release notes and `wl policy report`. A repository can keep any of this with a person:

```sh
wl config set policy-person release,expose --shared
```

### Decide what its numbers already say

The last point closes the loop. Each plan says what its change is for, how that is measured and
[when](loop.md). With `learn`, `wl` decides when those numbers leave no doubt:

```sh
wl policy grant --until learned --points spec,result,ready,merge,release,learn --review angles --follow-ups
```

It is a rule, and no model has a part in it. The same numbers always give the same decision:

| What the last reading says | What is decided |
| --- | --- |
| Every measure reached its target, every line of `## Success` passed, and every guardrail held | Keep |
| A measure did not reach it or a line of `## Success` failed, and every guardrail held | Iterate |
| A guardrail is crossed | Remove |
| A number has no data or no baseline, a person gave it, a check needs a person, or there are new errors | Yours. It tells you once, and looks again each day |

Every line of `## Success` counts by its state, whatever its words say. A line with several checks has the state of its worst
one, so a good number does not hide a command that failed. The reason of the decision names the lines.

An earlier date of the plan is only a reading. An initiative and its slices are always yours to decide. With a rollout, the dates count from the step that reached everybody. Add
`expose` and `--expose <flag>=100` to the grant, and the policy takes it there too.

**The next task.** With `--follow-ups`, a decision to iterate or to remove becomes a task in the place where your tasks
are, `tasks.track` or the issues of the code host. It has the numbers, what the change was for and the change that it
follows. It goes to your queue when `tasks.move` is bound and `queue-states` names the state `queued`, and then the same
policy takes it. The issues of a public project are public, and so are these numbers. Without `--follow-ups`, the
proposal waits for you:

```sh
wl learn <slug> --next-task            # shows the task, and creates nothing
wl learn <slug> --next-task --create   # creates what you read
```

**Its limits.** `--iterations` is how many attempts in a row it can ask for, 2 by default. After that, a change that does
not reach its target is yours. The runs, tokens and days of the grant count for every attempt.

**How to change it.** `wl learn <slug> --decision <keep|iterate|remove> --note "<why>"` replaces the decision with yours,
at any moment. The record keeps both. A task that exists already stays open, and `wl` says where it is.

### Look at the task again before others see the work

Hours can pass between the moment when the factory takes a task and the one when its change is merged. `wl` reads the task
again before it opens or updates the draft, before it marks it ready, and at the moment of the merge:

| What it finds | What it does |
| --- | --- |
| The task is open and asks for the same | Goes on |
| It was closed | Stops and tells you. The work stays where it is |
| It has the same number and its link is of another place, as a task of another project has | Stops and shows both links. The project can be in the path, in a parameter or after the `#`. A link that only has another title, or its parameters in another order, is the same one |
| Somebody has it now who did not have it before, unless `queue-assigned` is `take` | Stops and names that person |
| Its acceptance criteria, or how it is measured, changed | Stops and shows the difference |
| Who opened it [does not count](#say-whose-tasks-count) now, or the text that you accepted changed | Stops and says who opened it |
| Another part of its text changed | Goes on, and the pull request has a note |
| It cannot be read now | Opens the draft with a note. It is not marked ready or merged, and the next pass tries again |

When it stops, you have two ways:

```text
trim-titles  Its task 31 changed after the factory took it. It was closed. Its pull request stays a draft.
    To go on with the work as it is, run wl answer trim-titles "go on".
    To leave it, run wl drop trim-titles "<why>": a task that is still in the queue is then taken again and planned from its new text.
```

After `go on`, it does not ask again about the same change, and the pull request says that you went on. If the task is as it was again, `wl run <slug>` goes on
without an answer, and a merge goes on at the next pass.

**A card that left the queue is not a closed task.** `wl` moves cards itself, and many queues list only what is ready to
start. The command of [`tasks.item`](extending.md#read-one-task-again) reads one task wherever it is, and every recipe
with a queue brings it. Without that command, a task that is still in the queue counts as open. Of one that is not there,
nothing is known, so the policy does not merge it and tells you.

The grant keeps the command, like the one of the queue. A policy from before you bound it is still valid and reads only
the queue. Grant it again to use the command. If you use a recipe from an earlier version, apply it again first.

An attempt of a goal, the upkeep and a signal without a task have no text in a tracker, so nothing changes for them.

### Take work from a tracker

Bind `tasks.queue` to a command that prints a JSON list or one JSON object per
line. Items carry `id`, `title`, `body` and an HTTP link in `url`, which a list without pages can leave
out. A recipe binds the command for a common place:

| Where the tasks are | Recipe |
| --- | --- |
| The open issues with the label `wl-autonomous` | `wl config apply github-issues` |
| The open issues of a milestone | `wl config apply github-milestone --value milestone="Version 2"` |
| A column of a GitHub project | `wl config apply github-column --value owner=example --value project=3 --value column=Todo` |
| A Markdown list in the repository | `wl config apply markdown-list --value file=TODO.md` |

Each one is only a command, so you can edit it. The [extending guide](extending.md#read-tasks-from-another-place)
shows how to read another tracker, and what the Markdown list looks like.

Give each item written acceptance criteria. Put what is not decided yet under an `Open questions`
heading, one question for each list item or paragraph:

```markdown
## Open questions
- Which text replaces an empty title?
```

A policy does not approve the spec of that item until you have answered while it was being planned.
The run waits for you with the questions, also when the model tried to approve without asking. An
empty section or `None` leaves nothing open, and you can always approve the spec yourself. `wl` knows
that you answered, not whether the answer covers every question. A decision that is only missing
from the description still depends on the model noticing it.

The run slug comes from the title and the branch uses the repository’s naming pattern with the item number when available. A verified issue in the same repository adds `Closes #<number>` to the commit and pull request. Other tracker items are linked by URL. Use a `Type: fix` line when the
policy covers several kinds. An initiative item can name its existing plan with
`Initiative: <slug>` and `Slice: <slug>`.

Grant the policy after choosing the queue. For example, use
`wl policy grant --until draft --points spec --runs 3`. Run `wl factory` to
take untaken items in their own worktrees. Use `--parallel <n>` to set the
maximum concurrent runs up to the daily allowance. Work that needs an answer
stays available for the person, and intake moves on to the next item.
Dropping a run or closing its pull request without a merge lets the factory take
the labelled item again, with a new slug linked to the earlier run. Its old branch
and worktree remain for the person. A merged item needs a new tracker item.
If a token or time limit stops a run, the report breaks down recorded turns by
step, including refusals. Review the limit with `wl policy grant` or open an
already committed build with `wl pr <slug>` from your own terminal.

### Say whose tasks count

The text of a task decides what is built. It can also have a command, as in `checked by command "…"`, that `wl` runs on
this computer. So with nobody there, the factory only starts the tasks of people that you trust. A label is not enough,
because on most hosts whoever opened a task can change its text afterwards.

```sh
wl config set queue-authors ada,grace
```

| Value of `queue-authors` | Whose tasks the factory starts |
| --- | --- |
| `writers` | The accounts that can write to the repository. The code host says which ones. This is the default |
| Names, separated by commas | Those accounts, as the tracker names them |
| `anyone` | Every task of the queue |

- **Another tracker needs a value.** The code host cannot say who writes there, so `wl policy grant` asks for one first. For
  a Markdown list of the repository it is `anyone`, because whoever writes in it can already write in the project. Choose
  names when customers can open tasks with a form or an e-mail.
- **A policy keeps the value that it was given with.** You read it before you say yes, and a wider one needs a new grant.
- **A team can set it with `--shared`.** Your own value then only makes it stricter.
- **It is looked at again** [before others see the work](#look-at-the-task-again-before-others-see-the-work).
- **Only the factory asks.** A task that you start yourself goes on, and its plan names whoever opened it when that account
  cannot write. The tasks that `wl` makes of signals, routines and goals have their own rules.

The tasks of other people wait, and you hear about each one once:

```text
$ wl factory next
1. 41  Collapse repeated spaces: first in its column
Not now:
  57  Show the price twice: opened by example-visitor, who cannot write to this repository
  Next: read it, and accept its text as it is now with wl factory accept 57.
```

`wl factory accept 57` shows the text and the commands that it would run, and asks you. It counts for that text only. When
the text changes, the task waits again. When the host does not say who can write, the task waits and the next pass asks.

### Choose which task goes first

The factory takes the items in the order in which the command prints them. To use the priorities of your
board, say what decides, in order:

```sh
wl config set queue-order priority,position,oldest
wl config set queue-priorities urgent,high,normal,low
```

| Value of `queue-order` | What goes first |
| --- | --- |
| `source` | What the command prints first. This is the default |
| `priority` | The highest `priority` of `queue-priorities`. A number is a place in that list, so 1 is the first |
| `position` | The lowest `position`, which is the place in the column or the list |
| `oldest` | The earliest `createdAt` |

An item without a field goes after those that have it. The order of the command settles what is left.

An item with `blockedBy` waits until each of those items is merged, or is on the integration branch when
the policy ends there. The slices of a published plan wait for each other in the same way and keep the
order of their plan, whatever their priority.

`wl factory next` shows what the next pass would take, and why, without changing anything. It works
before you grant a policy, so you can try an order first:

```text
1. 42  Trim titles in the export: priority high, first in its column
2. 57  Show the total in the summary: priority normal, waiting since 2027-01-04
Not now:
  48  Export in the background: waits for 42
  51  Rewrite the importer: of kind feat, and the policy covers fix
```

Follow-ups of open pull requests go before any item, and maintenance goes after all of them. The next pass
reads both, so they are not in this list. When nothing can start before a merge, `wl status` and the report
name the pull requests that free the most work.

### Show the work on your board

The factory can move the card of a task while it works on it, so the board says the truth. Give your names to
the states that you want to see, and allow it in the grant:

```sh
wl config set queue-states "taken=In progress,waiting=Needs you,review=In review"
wl policy grant --until draft --points spec,result --move
```

| State | When |
| --- | --- |
| `taken` | The factory starts the task, or goes on with it after your answer |
| `waiting` | It needs you |
| `review` | Its pull request is open |
| `done` | It was merged |
| `returned` | Its work was dropped, or its pull request was closed without a merge |
| `queued` | [A signal deserves it](#turn-what-goes-wrong-into-tasks), and the task existed already |

A state without a name moves nothing. The recipes for GitHub have the command: `github-column` moves the card to
another column of its project, and `github-issues` and `github-milestone` change a label that already exists.
[Another tracker](extending.md#move-the-cards-of-another-tracker) needs a command of yours, bound to `tasks.move`.

- **It has its own permission.** `--comment` does not cover it, and a changed command needs a new grant.
- **It never moves a card that you moved.** The report says where it is. Put it back, and it follows the work again.
- **A failed move does not stop the work.** The report names it, and the next pass sends the latest state only.
- **It looks at the card afterwards.** A command that ends well and moves nothing
  [is told to you once](#see-that-each-action-had-its-effect).
- `wl` does not close the task. The pull request says `Closes`, or your tracker has its own rules.

An item that has somebody assigned stays in the queue, because that person has it. To take those too:

```sh
wl config set queue-assigned take
```

### Stop and report

Use `wl factory stop` to stop taking items while active work finishes. Its cards and comments wait until the factory starts again.
`wl factory report [--since <date>] [--json]` shows the recorded endpoint and
pull request, decisions with their evidence, stops and cost. `wl status`
shows the current factory state. A changed queue binding needs a fresh grant.

### Turn what goes wrong into tasks

A failure gets into the queue only when somebody sees it. Connect the places where yours appear, and say once
which ones deserve a task. Each place is a [source](extending.md#write-a-source-of-signals), and any command that
prints a list can be one:

```sh
wl config bind signals.app-errors command "node bin/errors.mjs"
wl config set signals.app-errors.when "people >= 5 or count >= 50"
wl config set signals.app-errors.ignore "labels has third-party"
wl signals
```

```text
app-errors, read 10:40: 2 deserve a task, 31 do not
  E-412  price is undefined            38 times, 12 people, since 2027-01-11
  E-415  Timeout reading the delivery  9 times, 7 people, since 2027-01-12
```

A rule compares `count` and `people` with numbers, `firstSeen` and `lastSeen` with dates, and `id`, `title`,
`location` and `url` with texts: `title has timeout`. Labels need `has`. Join comparisons with `and`, `or`, `not`
and parentheses. A field that a signal does not have decides nothing, so it never makes a task by itself.
`wl signals --explain E-412` says which rule decided, and with which values.

**What happens next is `signals-action`:**

| Value | What `wl` does with one that deserves a task |
| --- | --- |
| `list` | Shows it. This is the default |
| `propose` | Shows you the task that is ready: `wl signals send app-errors E-412`, and with `--create` it is sent |
| `create` | Sends it, up to three a day for each source, or your `signals.<name>.per-day` |

- **The task goes where your tasks are:** the code host, or the command of `tasks.track`. Without either, it stays
  in `wl signals`. Its shape is [a template](loop.md#your-own-templates).
- **One failure makes one task,** also when the connection fails halfway. If it comes back after a day without it,
  once its correction was released, a new task names the earlier change.
- **One that already has a task is not copied.** With `create` it goes into your queue, when `tasks.move` is bound
  and the state has a name: `wl config set queue-states "queued=Ready"`.
- **Private data stays on your machine.** The details of a signal are in `wl signals show`, and reach a task only
  with `signals-details on`. `wl` warns when the project is public.
- `wl signals dismiss app-errors E-412 --reason "<why>"` leaves one out, and `--until 2027-02-01` only for a time.
- `wl signals start app-errors E-412` starts its correction as a plan, with or without a task.

The factory reads the sources that were bound when you granted the policy, every 15 minutes or at your
`signals-interval`. If a command or a rule changes, it stops reading that one until you grant a policy again.

Anybody who uses your product can write the text of a signal. `wl` quotes it in the task and never takes a
criterion, a type or an order from it. The factory leaves these tasks in the queue, and you start each one, unless
you let it start them.

### Let the factory correct what fails

Name a source and a number in the grant, and the factory goes from a failure to its draft pull request by itself:

```sh
wl policy grant --points spec,result --signals app-errors=3
```

It starts at most three corrections of that source in any seven days, and none while three of them wait for your
review. It counts the recorded work, so more lanes, a restart or a new grant do not add any. All the limits of the
policy apply as well. It starts what [your rules](#turn-what-goes-wrong-into-tasks) say that deserves a task, with
or without a task in your tracker, and it needs no queue.

`queue-signals` says when: `after` the queue, which is the default, `before` it, or `urgent`, which puts before the
queue only what another rule chooses:

```sh
wl config set queue-signals urgent
wl config set signals.app-errors.urgent "people >= 50"
```

**A correction has to show the failure first.** Its plan needs a criterion with a test, and `wl` runs that test
without the change. When it passes there, nothing is committed, also with `test-sensitivity off`.

**When nobody can reproduce it, nothing is changed.** The work stops, and tells you what it tried and what is
missing. Answer with what you know, as in any [parked run](#answer-a-parked-run), or leave it. The factory starts it
again only when the signal says something else: its title, place, labels or details change, and not only its
numbers.

**After the release, `wl signals` says how it went:**

| What the source says | What `wl` does |
| --- | --- |
| Nothing about it for a day | It is stopped, and it leaves the list later |
| It goes on | It says so, and starts nothing else for it by itself |
| It stopped, and it is there again | It is a new failure, which names the earlier change |

What you dropped, or a pull request that you closed, is not started again either.

#### What stops a text from outside

Anybody who uses your product can write what the factory reads here. This is what it cannot do with it:

- **It cannot change what the work may do.** The commands and files of each step come from the policy and your
  settings. The text is quoted as evidence, and a hidden order in it opens nothing.
- **It cannot reach your main branch.** A correction ends in a draft, also when the policy reaches `ready` or
  `integrated` for other work. You read every one.
- **It cannot take over the factory.** The number of the grant is the most that it starts, however many failures
  arrive.
- **It cannot use a source that you did not see.** If its command or its rules change, the factory stops reading it
  until you grant a policy again.
- **The details stay on your machine** unless `signals-details` is `on`. Without them, the model does not see them
  either.

A model can still believe something false that a text says, so read the change as you would read one from somebody
that you do not know.

### Let routines propose maintenance

A queue holds what somebody wrote down. A routine finds work nobody wrote down, such as dependencies
that fell behind. It is a command of yours that prints proposals with their evidence, bound as
`maintenance.<name>`. For npm projects there is a recipe:

```sh
wl config apply npm-updates
wl maintain
```

`wl maintain` runs the routines and lists what they propose. It starts nothing. Look at a proposal,
then start its plan or dismiss it with the reason:

```sh
wl maintain show dependencies titles-2.4.1
wl maintain start dependencies titles-2.4.1
wl maintain dismiss dependencies titles-2.4.1 --reason "The package is going away"
```

A started proposal goes through the usual loop, with the routine's text as the source of its plan.
The records say what became of each one:

| What happened | What the routine's list says |
| --- | --- |
| Its pull request was merged | It is done, and the same `id` is not proposed again |
| Its pull request was closed without a merge, or the work was dropped | Dismissed, with that reason |
| The routine stopped reporting it before anybody started it | It leaves the list |
| The routine failed or printed something invalid | The earlier proposals stay, with the reason |

`wl status` says how many proposals are open and when they were read, without running a routine.

To let the factory start proposals by itself, name the routine and a number in the grant:

```sh
wl policy grant --points spec,result --maintain dependencies=2
```

The factory then starts at most two proposals of that routine in any seven days. It also starts none
while two of them are unfinished or in a draft, so drafts do not pile up while nobody reviews them.
All the limits of the policy apply as well: kinds, paths, diff, attempts, runs, tokens and time. A
proposal needs a `Type` line that the policy covers and written acceptance criteria.

- The queue goes first. Maintenance uses the places that are left. A repository without a queue can
  run the factory for its routines alone.
- Each routine is read once a day at most, however often the watch passes.
- The grant covers the command that was bound when you gave it. If the command changes, the factory
  stops using that routine, says so, and goes on with the queue until you grant a policy again.
- Maintenance ends at a draft pull request, also when the policy reaches `ready` or `integrated` for
  the work of the queue. You review every update.

`wl policy show` lists each routine with what it used. `wl log`, `wl status`, the factory report and
the notification name the routine behind a run, and `wl answer` answers one that is parked. The
[extending guide](extending.md#write-a-maintenance-routine) shows how to write a routine.

### Let the factory work towards a goal

A [goal](loop.md#working-towards-a-goal) is a result with its number that you agreed, such as a page under 200 KB.
Name it in the grant with a number, and the factory plans, builds and measures one attempt after another until the
goal is met or its limits end it:

```sh
wl goal approve lighter-home
wl policy grant --points spec,result --goals lighter-home=3
```

It starts at most three attempts at that goal in any seven days, counted from the recorded work, so more lanes, a
restart or a new grant do not add any. An idea that was dropped before its build counts too. The limits of the goal
and all those of the policy apply as well, and the smallest wins.

- **One attempt at a time.** Each one starts from the number that the last one left and from the history of what was
  tried, with the reason of each one that did not help.
- **Only a gain is proposed.** `wl` measures each attempt [before its commit](loop.md#attempts). One that brings none
  ends without a pull request, and that does not pause the factory. The model can also find that nothing helps. It
  says why, and the attempt ends there instead of waiting for you.
- **The queue goes first,** then goals, then maintenance. `wl config set queue-goals before` puts goals before the
  queue. The factory needs no queue to work for a goal.
- **The grant covers what you saw.** If somebody changes the document of the goal or what its metric is bound to, or
  you agree it again, the factory stops working for it until you grant a policy again.

An attempt goes as far as the policy says, because the goal is your own text. That gives two ways of working.

**You review each attempt.** This is the grant above, which ends in a draft pull request, or in one that is ready with
`--until ready`. The next attempt waits until you merge or close it:

| What you do with the pull request | What the factory does at its next pass |
| --- | --- |
| Merge it | Reads the number again on the default branch, and starts the next attempt if the goal still needs one |
| Close it | Counts it as an attempt that you did not want. The last comment of somebody who can write to the repository is its reason, and the next attempt reads it |
| Nothing yet | Waits, and goes on with the queue |

**Nobody is there.** With an integration branch, the reviews of `wl` decide instead of you, and each attempt starts
from the one before it:

```sh
wl config set review-minimum 8
wl policy grant --review angles --points spec,result,ready,integrate --until integrated --integration next --goals lighter-home=5
wl factory --watch
```

The number is read on the integration branch while it has attempts that the default branch lacks. When you come back,
the goal is met there, or its history says how far it got and why it stopped. The default branch did not change, and
[one pull request](#integrate-reviewed-work) brings everything to it.

A goal that is read `after each release` waits for each change to be released, in both ways of working. Record the
release with `wl release`, as for any other change.

**It says when it stops,** once, with the notice `goal`: met, no progress, no attempts left, past its date, changed
since the grant, or a measure that cannot be read. A measure that fails is tried again every hour. `wl policy show`
says what is left of the grant, and `wl goal lighter-home`, `wl status`, `wl view` and the factory report say what
each attempt moved:

```console
$ wl policy show
…
Goal lighter-home: 2 of 3 attempts started in seven days. page-weight: 318 KB, from 412. The goal is at most 200. 2 of 5 attempts, until 2027-02-01. The next one waits for lighter-home-2.
```

An attempt has no task in your tracker, so it has no card on a board of `tasks.move`.

### Keep the factory watching

`wl factory` makes one pass over the queue and ends. `wl factory --watch` repeats the pass, every
5 minutes or at the `--interval <minutes>` you choose. Each pass reads the queue, takes new items
within the limits and resumes the runs you have answered.

```sh
wl factory --watch --parallel 2
```

The watch ends when the policy expires or is revoked, when you run `wl factory stop`, or when the
queue binding changes. An interrupt such as Ctrl-C asks for the same end as `wl factory stop`:
active runs finish first. A new grant with the same queue replaces the limits without a restart.
When the queue cannot be read, the pass records why and the next one tries again.

A repository has one watch at a time, and a second is refused with the time the first one started.
If the process of a watch is gone, `wl status` reports it as stale and `wl factory --watch`
replaces it, together with the runs it left in the middle of a step.

A spent daily allowance does not end the watch. It waits for the next UTC day, when the
allowance is counted from zero, and `wl status` says when that is. The limits for each run stay
the same.

A run can be half done when the day ends, or when it used the part of the day that it was given while
others worked. It stops there and says from when it goes on. The watch takes it up again by itself,
before anything new, and tells nobody. Without a watch, `wl run <slug>` goes on with it from that
moment. A run that reached its own limit is different: only you can raise it, so it waits for you.

### Start the watch again by itself

A terminal closes, and a machine restarts. The factory service is the same watch, started by your system instead of by
you. See what it would write, then install it:

```sh
wl factory service install
wl factory service install --apply
```

It is a launch agent on macOS and a user unit of systemd on Linux, for your user only, so no administrator is needed.
Each repository has its own. It starts when you sign in, and again when it fails.

| Command | What it does |
| --- | --- |
| `wl factory service status` | Says whether it is installed and working, what it waits for, and the last lines of its log |
| `wl factory stop` | Stops taking work. It stays stopped, also after a restart |
| `wl factory start` | Goes on after a stop, or after it gave up |
| `wl factory service remove --apply` | Ends it and removes its file |

It runs `wl factory --watch --stay`. Where a watch would end, `--stay` waits and says for what:

- **Without a policy**, or with one that expired, it takes no work. It goes on when you grant another one. Installing
  the service gives no permission.
- **After an error** it starts again, after 1 minute, then 2, then 4, up to an hour. An hour of work without an error
  starts the count again. After `factory-restarts` in a row, 5 by default, it gives up and runs `notify.person`.
- **After a restart of the machine** it recovers the runs that were left in the middle of a step.

`factory-interval` and `factory-parallel` are settings, so the service, your terminal and the rest of your team can
share them. The options of a command win.

```sh
wl config set factory-parallel 2
```

**It starts through your own shell**, as a terminal does, so your clients are on the PATH and signed in. No value of
your environment is written in its file. The install starts `wl` in the same way first, and says which client would not
work there. `wl factory service check` repeats that look.

**What it cannot do.** It does not run while a laptop sleeps. On Linux it needs one command to run without a session,
which `wl` shows and does not run. macOS can ask whether it may use an external disk or a folder such as Documents, and
until you allow it the service cannot work there. The install waits for an answer of the service and says when there is
none.

If you move the repository, remove the service before and install it again after.

#### With another tool

Anything that keeps a process alive can do the same. A container that has the repository, its store and the clients:

```yaml
services:
  factory:
    image: your-image-with-wl-and-its-clients
    command: wl factory --watch --stay
    working_dir: /work/project
    restart: on-failure
```

A scheduler can make one pass each time, which ends by itself:

```text
*/30 * * * * cd "$HOME/code/project" && wl factory
```

### When the problem is not the task

A run that cannot go on is parked, and the factory takes the next task. When the base does not pass its checks or a
sign-in expired, the next one would end in the same way. The factory then takes nothing new, and comes back by itself:

| What happens | What the factory does | It goes on |
| --- | --- | --- |
| The checks fail on the base | Takes nothing new, before any turn of a model | When the base changes, and it looks again after an hour |
| A client has no sign-in that works | Uses `factory-fallback`, or takes nothing new | When the client says that it is signed in, or works again |
| A client reached the limit of its account | The same | At the time that the client gives, or after longer and longer pauses |
| The queue, the code host or the service of a client does not answer | Tries again after 1, 2, 4 minutes and so on, up to an hour | When it answers |
| Several tasks in a row stop for the same cause | Takes nothing new, and asks you | When you answer one of them, or with `wl factory start` |
| The pipeline of the default branch fails after [a merge of the policy](#merge-with-nobody-there) | Takes nothing new, merges nothing, and prepares the way back | When that branch passes, or with `wl factory start` |
| One task fails again and the others do not | Parks that task, and goes on | At once |

`wl status`, `wl factory report` and the log of the service give the cause and since when, and your
[`notify.person`](#hear-from-the-factory-without-looking) command hears it once, with the kind `paused`:

```text
Nothing new since 2026-12-01T02:10:00.000Z: npm test fails on main. It goes on when main changes, and looks again at 2026-12-01T03:10:00.000Z.
```

- Only the intake stops. Answers, follow-ups and what is already open go on when they can.
- A task that met the problem is not parked. It waits and goes on by itself, with the attempts that it had, and it goes
  first: it is how the factory finds out that the problem ended.
- The base is checked in a worktree of its own, once for each commit. A build that starts from it does not repeat the
  checks.
- `factory-pause-after` is how many tasks in a row are enough, 3 by default. A question or a decision never counts,
  because it belongs to its task. `off` parks each task as before.
- `factory-fallback codex,opencode:provider/model` names the clients that a new task can use while yours cannot
  work. It uses the first one that can, for all its steps. A task that already started waits for its own.

`wl` never repairs the base by itself, and a build does not start on a base that fails. Correct it yourself, or revert
what broke it. Only what a policy merged comes with a draft that takes it back.

### Get a draft to green

A draft is not the end of an item. At each pass, `wl factory` and `wl factory --watch` read the open
pull requests that the factory opened, before they take anything new:

| What the code host says | What the pass does |
| --- | --- |
| Some check is still running | Nothing. The next pass reads it again |
| All green, and nothing was asked | Nothing. A comment can still come later. With [`--review angles`](#go-to-ready-with-nobody-there) and the ready point, it marks the pull request ready. With `--until merged`, it [merges it](#merge-with-nobody-there) |
| A check failed, or a change was asked for in a line of a file | One follow-up on the same branch, which updates the pull request |
| A check was cancelled, or failed without any output | Leaves it to you |
| A check that failed also fails on the base commit | Leaves it to you, because the change did not break it |
| The same check fails with the same output after a follow-up | Leaves it to you |
| A comment asks something, or names no line of a file | Leaves it to you |
| It is merged or closed | Nothing. `wl release <slug>` records it |
| It cannot be read | Says so in the report. The next pass tries again |

`wl` never waits for a check inside a pass, and it never runs a failed check again. Between two
passes nothing is asked of the host, so `wl status`, `wl log` and the report repeat what the last pass
read, with the number of the follow-up.

A follow-up is an attempt of the same build. It counts for `--attempts`, spends from the allowances of
the run and of the day, and needs the result point in the policy:

```sh
wl policy grant --points spec,result --until draft --attempts 3
```

**Which checks count.** The ones that the repository requires. When it requires none, as in many
private repositories, all of them count. This is the same for `wl run`.

**Whose words count.** With nobody there, only a comment of an account that can write to the
repository starts a follow-up. The host says which ones can: write or admin permission on GitHub, the
Developer role or a higher one on GitLab. Any other comment, also one of an app, waits for you, and you
are told once. `wl run <slug>` from your terminal answers every comment, because you decided to run it,
and it says which accounts cannot write.

The text of a comment or of a log reaches the model quoted, as evidence of what is wrong. It cannot
change the approved spec, the paths that the policy allows or the policy.

### After a crash

When the machine restarts or the terminal closes in the middle of a step, `wl status` and the
factory report show the run as interrupted, with its step and the time. The next watch recovers
such runs before it takes new items. `wl run <slug>` recovers one run without a watch. Nothing
starts the watch again by itself.

Recovery takes the run back to its last recorded state:

1. It stops the client process that was left behind, only when that is certainly the same process.
2. It puts the checkout's work files back. A spec draft of the client is kept, and when you changed
   the spec since then, your version stays and the draft is saved as `spec.interrupted.md`.
3. It records a commit or a pull request that already exists, when it matches the checked tree.
4. It continues from the recorded step in a new client session. An answer you had given is used
   again if its step has not changed, in the session that asked, because it only counts there.

The interrupted turn counts towards the run and the day. It is read from the client's own record.
Without a readable record, everything the turn was allowed to use counts as spent.

The run is parked, and you are told as for any other stop, when recovery cannot be sure: a client
that may still be running, changes outside the policy's paths, or a commit that does not match the
checked tree. The same happens when a step is interrupted a second time without progress. Recovery
deletes nothing and never repeats a commit, a pull request, a comment or a notification.

A lock left by an earlier version does not say who holds it, so it is never taken over. The refusal
names the file to remove once you have checked that no `wl run` or `wl factory` is working there.

### See what happened while you were away

`wl status` starts with what needs you, and `wl log` tells what the factory did since you last
looked. For one item, `wl log <slug>` tells every turn with its model, time and tokens, what was
refused, your answers, the findings of a review and why the run stopped:

```text
default-titles: Default empty titles

2026-12-01
  09:14  Taken from the queue: “Default empty titles”
  09:14  Run started: plan with opencode small-model, build with opencode large-model
  09:16  Turn ended, plan: plan.checked (opencode small-model, 95s, 4100 output tokens).
  09:16  Asked the person: “Which text replaces an empty title?”
           Next: wl run default-titles --reply "<answer>"
  11:20  Answered: “Use Untitled.”
```

`wl factory report` still gives the totals of the queue. The [loop guide](loop.md) explains how `wl`
knows when you last looked.

### See that each action had its effect

A command can end well and change nothing, and an answer can be lost on the way. So `wl` reads again what it changed,
and records what it saw. `wl factory report`, `wl policy report`, `wl log <slug>` and
[the proof of the change](loop.md#sending-the-proof-of-a-change) show it.

| After `wl` | It looks at |
| --- | --- |
| Opened a draft or marked it ready | The pull request: its state, whether it is a draft, and its commit |
| Merged or recorded a release | The pull request that it reads anyway: whether it is merged, and with which commit |
| Changed a flag | What the flag says |
| Moved a card | The card, with [`tasks.item`](extending.md#read-one-task-again) |
| Made a task | The task: its title, whether it is open, and its card |
| Left a comment, or sent you a message | Nothing, because no command reads them |

There are four answers:

| It says | What it means | What `wl` does |
| --- | --- | --- |
| Seen | It is as it was asked | Goes on |
| Seen, and what it is instead | It is not as it was asked, also at a second look | Tells you once, and what depends on it waits |
| Not known yet | It could not be read, or the first look found something else, because some services take a moment | Looks again at its next pass, before it does anything more with it |
| Not seen | Nothing reads it, and the line says why | Goes on |

- **A lost answer is not a failure.** When `wl` ended or the connection fell before the answer, it looks first. What is
  already done is not done again.
- **Only what depends on it waits.** A release waits for its merge, the next step of a flag waits for the one before, and
  a card stays where it is. The rest of the queue goes on. Taking a flag back because of its numbers never waits.
- **It looks once for each action in a pass.** A merge and a release need no reading of their own.

After you correct it, `wl factory start` tells the factory to go on with cards, tasks, merges and flags. A pull request that is not
as it was asked stops its own run, and the message has the command that goes on with it.

### Answer a parked run

A run that needs you is parked. It gives its place to the next item, and only your answer or your
own `wl run <slug>` resumes it. `wl status` shows each parked run first, with its question and how
long it has waited. Answer from your own terminal:

```sh
wl answer shorten-titles "Mark a shortened title with an ellipsis."
```

The command records the answer and returns. The watch resumes the run with it at its next pass,
in the client session that asked. A ready decision takes only `approve`, for the committed tree
you reviewed. If the run moved on after you were asked, the answer is refused and you are asked
again with the reason. A stop that an answer cannot resolve, such as a limit, names its own next
step. `wl run <slug> --reply "<answer>"` still answers and waits for the turn.

To hear about it without looking, bind [`notify.person`](#hear-from-the-factory-without-looking) to a command. Each
stop is sent once.

`wl factory report` lists the escalations with how long each waited and how it ended.

### Hear from the factory without looking

`wl status` has every fact of this section. To get them where you are, bind `notify.person` to a command. Run
`wl config detect` to see the recipe for your desktop, and apply it if you want it, with
`wl config apply notify-macos --user` or `wl config apply notify-linux --user`. The
[extending guide](extending.md#tell-the-person-about-a-parked-run) describes the variables and
shows a webhook.

`notify-about` chooses what you hear, separated by commas, or `none`:

| Kind | When | By default |
| --- | --- | --- |
| `parked` | A run needs an answer | Yes |
| `policy` | The policy ends in less than `notify-before`, 24 hours by default, or it ended | Yes |
| `paused` | The factory [takes nothing new](#when-the-problem-is-not-the-task), and why | Yes |
| `goal` | The factory works no more [for a goal](#let-the-factory-work-towards-a-goal), and why | Yes |
| `review` | A pull request waits for you, with the tasks that wait for its merge | No |
| `empty` | There are no tasks left to take | No |
| `summary` | What was done, what waits and what it cost, each `day` or `week` of `notify-summary` | No |

```sh
wl config set notify-about parked,policy,paused,goal,summary --user
wl config set notify-quiet 22:00-08:00 --user
```

- **Once for each cause.** You hear of it again only when it ended and came back, also after a restart.
- **Nothing is urgent.** In the hours of `notify-quiet`, in the time of the machine, nothing is sent. What waited comes
  after them in one message, without what was solved by then.
- **A policy that ends soon** is told with `wl policy extend --expires 7`, which gives it seven days more. Only you can
  run it. A policy that you granted for less than `notify-before` is told when it ends, and not before.
- **A failed message** is tried again at later passes, three times in all. One that was interrupted is not repeated,
  because it may have arrived. A message never stops the work.
- Messages are sent by `wl factory` and its watch. When neither runs, nothing is sent.

### Integrate reviewed work

With `--until integrated --integration <branch>`, work that you reviewed, or that passed
[a review by angles that you granted](#go-to-ready-with-nobody-there), advances
the named branch in order. The factory uses fast-forwards so the resulting tree
is the one that passed checks and review. If the branch diverges or a change
needs an update, the factory leaves it for the person to reconcile and recheck.
A dependent slice can use an earlier slice on that branch. One draft pull
request carries the integrated items to the person for review.

Tracker comments need both `--comment` in the grant and a separate
`tasks.comment` command binding. The GitHub recipes supply both bindings.
The comment command reads `WHOLELOOP_TASK_ID`, `WHOLELOOP_TASK_URL` and
`WHOLELOOP_TASK_COMMENT` from its environment. The factory reserves one
attempt for each item before sending, so an uncertain response cannot produce
a second comment, and the report says that nobody knows if it arrived. A command
that [looks for the comment before it writes](extending.md#send-a-comment-only-once)
can be sent once more.
