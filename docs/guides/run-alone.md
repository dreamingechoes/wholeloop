# Let a change go on alone

Take one change as far as its policy allows, and answer it when it stops.

## Run while away

Use `wl run <slug>` to continue a change, or `wl run --idea "<text>" --type fix` to start one. Set
`run-client` and `run-model` with `wl config set`, or select them for one run with `--client` and
`--model`. Add `--user` to keep a setting for every repository. The plan and the build can use
[different models](models.md#choose-a-model-for-each-step).

Headless plans and builds use their own worktree. The turn reads its spec and tracker item at
relative paths in that checkout, with the main work folder synchronized by `wl`. A planned endpoint
requires an approved spec and a built endpoint requires a checked commit. With an initiative, the
run selects a slice whose prerequisites are recorded.

When the initiative has [scopes](initiatives.md#releasing-an-initiative-in-parts), it goes on with
another one while a slice waits for you. If two slices wait for an answer, name the slice in your
reply. A policy never approves a PRD, its scopes or a rollout step.

Each [headless turn](../concepts.md#headless-turn) works on one step. The run reads its records to
choose the next step. It stops at the endpoint, on a refusal or a question, when a limit is reached,
or when the client fails or times out.

The report lists each step, the recorded decisions with their evidence, wall time, first-reply input
tokens when recorded, and output tokens. `wl doctor <client>` shows the sample plan prompt and skill
sizes and flags obsolete `wl-` skills. Headless skill permissions list the shipped names. `wl
status` shows the active or stopped [run](../concepts.md#run).

When the client recorded no usage for a turn, the turn counts all the tokens it was allowed, and the
report says so. A client whose records `wl` cannot read leaves the cost unavailable, which stops
further work.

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
| A script that the model wrote in the command, when [nobody answers its questions](questions.md#let-the-model-settle-a-question): code after an option such as `-c`, `-e` or `--eval`, as the program of `awk` or `sed`, or in a heredoc, in any language. Alone, or chained with the ones above | The turn goes on without it |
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
result. For npm, pnpm and yarn, `npm test` and `npm run test` are the same check. The extra turn is
given once for each step, and a second refusal of that kind stops the run.

So does any refusal by `wl` itself. If the refused turn was using your answer, the extra turn
receives it again, as long as the step you answered has not changed. A turn that had finished its
step is not repeated. Every turn counts towards the limits, and the report shows what was refused.

The grant says how many items a day it is enough for, and each step says [what it usually costs](costs.md#what-a-step-usually-costs) before it starts.

The grant and show reports name repository approval rules that narrow a grant, and the practical
endpoint. Repository settings take precedence over personal settings. A ready endpoint requires a
clear recorded review, yours or [the one by angles that you
granted](merge-alone.md#go-to-ready-with-nobody-there).

If a checked draft has an open `wl policy review <slug> --finding "<finding>"`, resume with `wl run
<slug>` to rework the same branch within the remaining policy attempts. `wl pr <slug> --status`
reads CI and the review comments of the published head.

A run can rework a failed check or a placed review finding from the person’s terminal or under a
policy covering the result point. The same attempt limit covers the original build and all
follow-ups. Questions and comments without a safe file location stop for the person.

The factory does this on its own, as [Get a draft to green](factory.md#get-a-draft-to-green)
explains.

Answer a stopped plan or build from your own terminal with `wl run <slug> --reply "<answer>"`.
The reply resumes the native session and is checked against the spec or checked
result it was asked about. Use `wl run <slug>` again after resolving a stop that
does not need a reply. For a ready decision, review the named committed tree and reply `approve` from your terminal, or record the finding with `wl policy review`.

A run that stops for the approval of a spec shows what you would approve: its file, goal and criteria. When the
last check of the spec found problems, the run names them and says that there is nothing to approve yet. Your
answer can still say how to correct it. It never approves a text that you had not been shown, so the run asks
once more when the spec is ready.

<!-- navigation: npm run docs writes it -->

---

[← Give a policy and try it first](policy.md) · [All the pages](../README.md) · [Review with nobody there →](unattended-reviews.md)
