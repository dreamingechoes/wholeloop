# The loop guide

Each [phase](philosophy.md#phase) works as an entry point or as part of the full loop. A [run](philosophy.md#run)
keeps its [events](philosophy.md#event) in the [store](philosophy.md#store), with a recorded
[decision point](philosophy.md#decision-point) whenever the person or a [policy](philosophy.md#policy) needs to decide.
For installation and a first change, see [Getting started](getting-started.md). For connecting
a team's tools, see [Extending](extending.md).

| Phase | Skill | Commands and decisions |
| --- | --- | --- |
| Discover | `wl-discover` | `wl discover start`, `angle`, `run`, `check`, `finish`, `verify`: research a [brief](philosophy.md#brief). |
| Frame | `wl-frame` | `wl frame start`, `decide`: decide go, hold or drop on a [problem](philosophy.md#problem). |
| Define | `wl-plan` | `wl plan start`, `check`, `approve`: approve a [spec](philosophy.md#spec) or [PRD](philosophy.md#prd). |
| Build | `wl-build` | `wl build start`, `wl check --for`, `wl build finish`, `commit`, `wl pr`: verify and approve the change. |
| Review | `wl-review` | Read the checked change against its intent and record findings through the review process. |
| Release | `wl-rollout` | `wl release`, `wl rollout`: observe the merge and decide exposure steps. |
| Learn | `wl-learn` | `wl learn`, `wl lessons`: measure success, decide keep, iterate or remove, and consider lessons. |

See the generated [command reference](commands.md) for every usage form.

## The loop

These examples use Claude Code's skill syntax. In Codex, invoke the same skills with a dollar
sign, such as `$wl-plan Filter empty rows`. The commands that suggest a skill print the form
for the current session, or for the only client installed when you run them from a terminal.

1. `/wl-plan <idea>`: the agent names the work (a short English slug and its type, such as
   `feat finance-tracker-cli`), drafts a short spec with acceptance criteria, and you approve it.
   Only your own words approve it: `wl plan approve` records the approval as yours, and says so,
   unless the `approvals` setting is `none`. Before it does, it reads the client's records for a
   message of yours, or an answer through the client's question tool, written since the plan last
   asked you something, and refuses the approval without one. The same check guards
   `wl frame decide` and `wl learn --decision`. Where the records cannot be read, the decision is
   recorded with `heard: unknown`, and `wl status` says it was decided without a check that you
   spoke. In your own terminal it is recorded as yours, and from anywhere else
   [it is refused](autonomy.md#what-counts-as-your-decision). A second
   frame or learn decision names the one it replaces. One reply can answer different decisions
   until the session asks a new question.
   A plan has a budget of output tokens, `plan-budget`. Between its steps the agent runs
   `wl plan check <slug>`, which reads what planning spent from the client's records, as
   `wl discover check` does for research, and says to keep going, to write the spec from 50% of
   the budget, since writing it costs about as much as the reading before, or to stop exploring past
   it. The budget covers exploring: reading, tracing and asking. Each check notes whether the spec
   exists yet, so once it does, the check reports what exploring took and what writing has cost
   so far, and `wl plan approve` prints both, such as `Planned in 9.3k: 6.1k exploring, within its
   budget of 10.0k, and 3.2k writing the spec.` Without a check before the spec existed, it prints
   the total, such as `Planned in 8.2k of 10.0k output tokens.` A plan over budget is still yours
   to approve. Once three plans here have been measured, `wl plan start` also prints the median
   cost of writing a spec in this repository.
   Once the spec exists, `wl plan check` runs the approval rules and records the planning spend even
   when it finds problems. Fix those problems and check again before asking for approval. A valid
   spec also prints what you approve: its path, its Goal, its
   criteria numbered, and the assumptions and open questions it holds. Asking for approval, the
   agent gives you the path, those assumptions and questions, any criterion worth a look and the
   decisions you did not take, and points to the spec rather than repeating it. Lessons from
   earlier builds are named once, by key, in a line each. For an initiative the check prints its
   path, Goal, acceptance items, assumptions and open questions. The approval request pins the
   document's hash. If a spec or PRD changes after that request, run `wl plan check` again and show
   the revision before asking for approval.
   For a feature, `wl plan start` reminds it to propose a `## Success` section, since a change
   users notice is worth checking after release. Success is a checklist in the same `checked by`
   forms, and when it is not, `wl plan approve` shows a line to copy. When earlier released work
   here kept check scripts next to its spec, `wl plan start` lists the five most recent with the
   files each merge changed, so a change to the same files reuses them as regression checks.
   Scripts named only in Success run before merge when they use the production origin, at rehearsal,
   or at learn. If a later merge touched the same files
   and did not name a regression script in its approved criteria, the earlier script is
   reported as replaced by name and left out of the list.

   An idea larger than one change becomes an [initiative](philosophy.md#initiative). `wl plan start <slug> --type initiative
   "<goal>"` writes a product requirements document (PRD) skeleton in `initiative.md`. It holds
   the problem, hypothesis, audience, goal, acceptance, measurement plan, rollout, launch, risks,
   out of scope and two to seven slices. From a frame, the problem and success measure start the
   hypothesis and first measurement row. From a brief, its answer starts the Problem. Use
   `--prd <path>` to import Markdown and see which recognised sections still need filling in.
   `wl plan approve` checks the PRD sections and the slices, records the approved document, and
   prints the command for the first slice. Each slice is then planned, built, reviewed and
   released as a change of its own, started with `--in <initiative>`. `wl` refuses to start a
   slice until the one before it is merged, so each lands on the ones before it. A slice that
   needs none of them, or only some, says so: `(<type>, after none)` or `(<type>, after <slug>)`.
   It can then be built while the others are in progress, in a session of its own and its own
   worktree; `wl next` lists every slice ready to start, after whatever else it names first. `wl status`
   shows the initiative's progress, the slices in progress, and each slice's place, and a slice's release notes name it.
   A slice adds `Covers: acceptance 1, 2; instruments signup-rate; adds flag new-checkout` under
   its slice line as needed. Its start prints the approved Problem and Goal and only its covered
   acceptance, measurement rows and flag. The release of a slice ends with `Next: wl next`.
   To change an approved initiative, edit its plan and approve it again. Add slices or remove and
   reorder unstarted ones. Keep started slices in order with their approved dependencies, or drop
   an abandoned slice before removing it. Update any dependencies on a dropped slice. Approval
   lists what was added, removed or moved and which dependencies changed. A revision can leave
   one merged or in-progress slice. If none remain, drop the initiative. `wl next` uses the revised plan.
   When a team follows the work somewhere else, [publish the plan](#publishing-a-plan) as a
   milestone with one issue per slice.
   An initiative with parts that are useful on their own can
   [release and measure each one](#releasing-an-initiative-in-parts).
2. `/wl-build <slug>`: `wl` first checks that the base passes, so an existing failure never costs
   an attempt, and refuses a base that is behind origin, so the change never builds on code that
   is already out of date. Without a network it says so and builds on the local base. The agent then implements the spec on its own branch and runs `wl check` until the
   project's checks pass, up to a limit. The build runs in its own worktree,
   in [your folder for the repository](#where-everything-lives): your checkout keeps its branch and
   any uncommitted changes, and `wl` commands work from either place. `wl open <slug>` prints where
   the spec and the worktree are, and `--editor` opens them. A new worktree holds only what
   git tracks, so `wl` first links the ignored files listed in `worktree-links`, such as `.env`,
   and runs the setup command: the one in `setup`, or the one the lockfile implies (`npm ci` for
   `package-lock.json`, and likewise for the other [conventions](#checks)). A failed setup cleans up
   the worktree and branch it created. Repeat `wl build start` after an interruption. If there are
   changes or new commits, review them before discarding them with `wl clean <slug> --discard`.
   `wl config set worktrees off` builds on your checkout instead. When a check the agent wrote fails because of the check
   itself, it records why in one line with `wl build note <slug> "<cause>"`, and `wl lessons`
   shows those causes once two builds have needed one. A file the spec deletes, or one that
   becomes a build output and must leave the index, goes with `wl build remove <slug> <path>...`,
   adding `--keep` to stop tracking it while it stays on disk. It removes only files inside the
   build, outside `.wholeloop/`, and changes nothing when any path is refused.
3. `wl build finish` says whether to ask you to review the result or commit and open the pull
   request now, according to the build's approval level. `wl build commit` commits exactly what
   passed.
4. `wl pr <slug>` opens a draft pull request with the spec and the check results. With `--ready`
   it opens it ready for review, or marks the build's open draft ready. When there is other
   work to report, it points to `wl next`.
   Set the production origin with `wl config set site <url>`. `wl pr` runs the approved Success
   commands that use that origin before the merge. It records and prints them as `before the change`
   and adds them under Success in the pull request. A check for the new behaviour may fail on
   production at this point. Read the failure output to distinguish that from a broken check.
   With no site, no matching Success commands or `wl pr --no-wait`, the checks are skipped.
   Run
   `wl learn <slug> --rehearse` before merging. It waits for the pull request head's preview
   deployment, also while the pull request's checks are still running and no deployment exists
   yet. When the checks have finished and none is recorded, it reads once more within 20 seconds,
   since a provider records the deployment a moment after its check. It substitutes its origin in the spec's Success commands, also where a shell variable
   follows the origin, as in `https://example.com$path`. It lists commands without the production
   origin as not rehearsable, and `wl plan approve` lists the Success lines that will not be
   rehearsed, and why, before the build starts. Missing configuration or preview exits
   with 3, and so does a preview that requires authentication: it answers 401 or 403, or
   redirects to another host. The refusal starts with `Success not rehearsed: <reason>.`, and
   its next step quotes the line to end the reply with, before how to give rehearsals access.
   The refusal is also commented on the pull request, once per reason and head commit, with the
   Success lines to check by hand; a later rehearsal that runs comments its result. No check result
   is recorded, but the refusal is: `wl status` shows `Success not rehearsed` with its reason on
   the pull request until a rehearsal runs or the change merges, and `wl next`, in any session,
   tells the person to check the preview. `wl pr` says the rehearsal comes next and that its
   result, whatever it is, goes in the reply. To rehearse on a protected preview, name
   the provider's bypass header and the environment variable holding its secret with
   `wl config set preview-header "<Header-Name>:<ENV_VAR>"`. The rehearsal then runs a proxy on
   the loopback interface that adds the header, and the Success commands reach the preview
   through it, so the secret is in no command, output or record. A failed check exits with 1
   and shows its spec line. Failed Success and acceptance-criterion commands show their last ten
   output lines, up to 1,000 characters. After approval, revise that line with `wl plan approve <slug>` and
   rehearse again. Production checks still run at learn.
5. After the person merges the pull request, `wl release <slug>` records the merge and writes
   release notes from what `wl` recorded. Criteria `wl` could not verify appear as confirmed
   when the reviewer ticked their box in the pull request, and as not confirmed, with a
   warning, when nobody did. Scripts kept with the spec are named by what they are, since the
   work folder is not committed, and criteria verified by one run of the same command are listed
   one per line under it. It also says what the repository needs before the next change,
   with the exact commands: leaving the merged branch, pulling the default branch, cleaning up
   the local build with `wl clean <slug>`, and removing the branch from origin. When the local
   branch has commits beyond the merge, release names them. Release records the merge and
   leaves the cleanup for you to request.
   When the pull request was closed without being merged, it records that instead and exits with
   1, so `wl next` and `wl status` stop waiting for it; a later merge is still recorded.
   Release reports deployment from the merge commit's statuses and checks.
6. Once the change has had time to show its effect, `/wl-learn <slug>` checks what the spec's
   `## Success` section names and records the person's decision: keep, iterate or remove.
   If deployment is still running, `wl learn` checks again every 15 seconds for up to 10 minutes
   before running the Success checks. Within ten minutes of the merge, a deployment not yet
   recorded is read once more within 20 seconds. `--no-wait` runs them immediately. A failed deployment
   is shown alongside the results.
   It also shows criteria the reviewer confirmed when `wl release` recorded the merge. A
   plan that follows an iterate or remove starts with `wl plan start <slug> --after
   <earlier-slug>`: it prints the earlier decision and its note, `wl status` shows the link, and
   the release notes open with the change it iterates on or removes. For a slice, `wl learn`
   gives its place in the initiative and the number of slices merged.
7. `wl lessons` (or `/wl-learn` without a slug) reports patterns that recur across recorded
   runs, each with its evidence and a suggestion: checks or criteria that keep failing on the
   first attempt, criteria `wl` cannot verify, builds that run out of attempts or need
   follow-ups, a base that already fails, and changes the person sent back after release, with
   their reasons. When nothing recurs, it says what it looked for. It changes nothing. The same
   lessons, for the current repository only, end the output of `wl plan start` and
   `wl build start`, so the next spec and build can avoid them. When criteria kept failing
   first, the lesson shows what each build's failing command printed, or the build's own note.
   When a build's notes describe something since fixed, `wl lessons --retire <build> --note
   "<why>"` stops lessons, and the plans that print them, from repeating them; the build still
   counts, and `wl lessons --json` lists retired notes with their reason.

   A lesson about something the repository always does belongs in its guidance. Each lesson
   ends with its id in brackets, such as `[own-check]`, and `wl plan start <slug> --lesson <id>`
   starts a docs change that adopts it: the spec, the build, the review and the merge are the
   usual ones, so the guidance line is approved and can be undone like any other change. The
   run records the lesson and its builds, `wl status` shows it, and the release notes name it.
   Once merged, `wl lessons` follows it under `Adopted:`, counting the builds in the repository
   that started after the merge and those that repeated the pattern. With fewer than three it is
   too early to tell; when two repeat it, the guidance has not helped yet, and the person can
   revise it or remove it. An adopted lesson is not reported as current, nor printed when a plan
   or a build starts, unless it recurs after the merge.
8. `wl next` says what to do next in this repository, with its command: work in progress first
   (a spec to approve, a build, a commit without its pull request), then a pull request to record
   once merged, then a release waiting for its decision, then the next slice of an initiative once
   the earlier ones are merged, and otherwise an idea to plan. The oldest comes first, and the
   rest at the same level are counted. With `chain` on, an action that needs nothing from the
   person until its own decision point (building, opening the pull request, planning a slice up
   to its approval) adds `Follow it now.`, and the agent goes on without asking. `wl next` looks
   through those levels first for work this session can do. Work whose latest step ran in another
   recognised session appears with its command under `In other sessions:`, including pending
   decisions. If every action is held elsewhere, it leads with the first of those actions. The
   person can still choose its command; `Follow it now.` only applies to this session's work. The
   rollout, checkpoints and decision of an approved initiative belong to no session, so every one
   offers them. Without checkpoints, the decision is offered once the rollout is complete, or once the
   slices are merged when the initiative has a Success section and no flag. Until it is taken, `wl status`
   lists it under what waits for you, as it does with the decision of any change and with a checkpoint
   whose day came. Otherwise, an initiative whose slices are all merged or dropped
   shows as `done`.

   `wl status` answers what needs you. It groups the work of the repository: waiting for your answer
   or decision, stopped by a refusal, a limit or an error, working now, ready for you to review, and
   everything else. Each item has one line with where it is, the next command, how long it has been
   there and what its headless turns took:

   ```text
   Waiting for your answer or decision
     default-titles   planning   Which text replaces an empty title? Next: wl answer default-titles "<answer>" (for 2h 5m, 3m and 4.1k output tokens in 1 turn)

   Ready for you to review
     collapse-spaces  in review  https://github.com/example/tasks/pull/7, then wl release collapse-spaces once it is merged (for 40m)
   ```

   `wl log` answers what happened. It tells what changed in every item since you last looked, or in
   the last day the first time, one line for each event that matters:

   ```text
   What happened since 2026-12-01 09:10, when you last looked:

   2026-12-01
     09:12  collapse-spaces  Taken from the queue: “Collapse repeated spaces”
     09:14  default-titles   Asked the person: “Which text replaces an empty title?”
     09:31  collapse-spaces  Pull request opened: https://github.com/example/tasks/pull/7
   ```

   `wl log <slug>` tells the whole story of one item, with its turns, refusals, checks, findings and
   commits, also when you built it in a session of your own. `--since <date>` chooses another start.
   The time of your last look is kept for each repository in your own store. It moves only when
   `wl log` prints in your own terminal, so `--json`, `--since`, a script or an agent that reads the
   log never hides anything from you. Both commands only read what `wl` recorded. They ask nothing
   of the code host: `wl next` names a pull request that conflicts with its base.

   `wl view` shows the work of every project in one page. [Seeing all the work in a page](#seeing-all-the-work-in-a-page)
   says what it has.

   `wl status` shows the latest run of each slug and says how many earlier runs it left out.
   `wl status <slug>` shows one piece of work, with the slices and scopes of an initiative.
   `wl status --all` lists the full history across repositories. `--json` keeps the full history
   in its scope and marks earlier runs with `replaced: true`. `wl status` names leftover
   build worktrees and offers `wl clean` for the ones a merged or
   dropped run owns. Review a leftover without a recorded owner before removing it.

   `wl cost <slug>` shows what each step of a run cost: plan, each approved revision, build,
   each follow-up, release, rollout, learn and drop, with the time, the person's messages,
   the tool calls and the tokens, read from the client's own session files. Each event `wl`
   records names the client session it ran in; for runs recorded before that, the session is
   found by repository and time, and the report says so. A step whose session cannot be read
   shows its time from the record and the rest as unknown, with the reason. A rollout and its
   checkpoints can alternate for days, and each has one row that adds up its parts. Only the turns
   that recorded something for them count, or that started with `/wl-rollout` or `/wl-learn`, because
   the same session does other work meanwhile. A reading of a
   metric counts in the step that asked for it. The `Steps` row adds up the steps. When subagents contribute, a line shows their thread count and share of the
   totals, and JSON includes the breakdown per step and in the total. Another line counts
   the turns that fall between steps in no row, such as cleaning
   up branches after a release, or other work in the days of a rollout. Shared turns split at recorded events, and intervening turns
   that belong to another run stay with that run. Time is the client's working time without
   pauses between turns, and a shared turn is marked. JSON adds `activeSeconds` alongside the
   original times. Dropped runs report their cost and the reason.
   `wl cost` without a slug totals the runs in the current repository, including drops. Money is
   left out: prices change and depend on the plan.

`wl <command> --help` shows how each command is used.


## Seeing all the work in a page

`wl view` reads all the work of every project at once, from any folder, writes a page with it and
opens it in your browser:

```text
$ wl view
4 things need you in 2 projects. Read at 09:12.
Page: file:///…/view/index.html
```

- **Work** has the groups of `wl status`, with what needs you first. A filter leaves only that, what is
  working or what is ready to review. Each item shows what it asks and the commands that answer it, its
  five phases, its criteria with their proof, its review, its story and its cost.
- **Results** has the number of each change before and after its release, and whether it helped. It also
  has each [goal](#working-towards-a-goal), with its target as a line and what every attempt reached. The
  attempts that were not proposed are drawn apart.
- **Factory** has what it did in the last day, what stopped and how much of its limits is used.

![The results with invented changes: two helped, one did not and one is not known yet, each with its number before and after. Below them, a goal with three attempts](images/view-results.png)

![The factory with invented work: how much of its limits is used, its turns during the night and the task that stopped](images/view-factory.png)

From a client, invoke the `wl-view` skill: `/wl-view` in Claude Code, `$wl-view` in Codex or `@wl-view`
in OpenCode. It runs the same command and repeats the line with what needs you. The first time that
you have work in two projects, `wl next` and `wl status --all` say it once.

`wl view <slug>` starts at that piece of work. `--no-open` only prints the address, as `wl` does by
itself in a remote session, without a screen and in a turn without a person.

The page shows the records as they were when it was written, and says so after an hour. Run the
command again to write it again. It cannot run anything: its buttons copy a command, for you to run
in your terminal or say to your client. It asks no other machine for anything, and only your user can
read its file, which is in the folder of the records. The browser remembers the filter and the theme.

With `--json` and no slug it prints the same data as one object and writes no page, for an app or a
script. Its sentences can be shown as they are. Reading changes no record, and it does not count as a look at
`wl log`. What cannot be read is named, and the rest is complete. Costs come from the session files of
the clients, which is slow, so the cost of finished work is kept in your store. One look spends about
five seconds on costs that were never read. The others say `not ready`, and the next look goes on
with them.

### Deciding about a change that stopped

A change that stopped or waits for you starts with what you need to decide about it:

- **One reason**, with its own words and its own mark. *Not met* and *failed* are about the change. A
  check that *could not run* and a question say nothing about it, so they never look like a failure.
  What else was wrong is below, closed.
- **Now** is what was seen, in which check and which attempt. **Before** is what the same check said in
  the attempt before, or before the change.
- **Where** has the lines that a finding or the output of the check names, up to 40. An output that
  names a test and the code gives the code. When nothing names a place there is no guess: it has the
  list of files of the change.
- **Left** is what the settings and the policy still allow, and when a day is counted again.
- **You can** has what `wl` accepts now, each with its command to copy.

What the record or the repository cannot say is left out, and a sentence says that it is missing. The
page has no secret that `wl` hides, and writes your home folder as `~`.

Each command that you copy says where it acts and what the page had seen:

```text
wl --in ~/work/orders --seen unique-products-a1b2c3:14 build start unique-products --limit 5
```

`--in` is the folder of its project, so it acts there from any other folder. `--seen` is the moment of
the change that you saw. When its record has gone on since then, `wl` says so, changes nothing and ends
with 3. Both go before any command of `wl`. A turn that `wl` started cannot use them.

With `--json`, `ask` has the same parts as optional fields. A policy never waits for this page: it has
the changes that the policy left to you.

## Sending the proof of a change

Somebody who reviews a change, or who only wants to know what was done, does not have your records.
`wl view <slug> --to <file>` writes what they need in one page:

```text
$ wl view unique-products --to unique-products.html
Proof of unique-products, commit 3f2a91c: 4 criteria, 1 of them proven, 2 reviews, approved by a policy and not by a person.
  Left out: 2 paths of this machine, 1 address of the network.
Written: unique-products.html
```

![The proof of an invented change: what was asked, and how each of its four criteria is proven, held before, not compared or judged by a person](images/proof.png)

It opens in any browser without `wl` and without a network, and it has seven parts:

1. **What was asked**, and what had to be true for it to be done.
2. **How each one is proven**: its check, and its result with and without the change. Only a criterion
   whose check fails without the change says *Proven*. One that held before, that was not tried without
   the change or that a person judged says that, with another sign.
3. **What you have to know**: a check that the change altered, a finding that somebody accepted, a new
   dependency, and what was decided with no person to ask.
4. **The review**: each angle, its score, what it needed, and whether another model read it.
5. **Who decided each step**: a person, the settings, or a policy, and then what that policy allowed.
6. **What happened after** its release, when its record says it.
7. **The commit, its files and its cost.**

What the record does not say is named, for example in a change of an earlier version.

**What stays out.** The paths of your machine, the names and addresses of people, the addresses of your
network and the values of secrets are taken out of every text, and the page says how many. What the
checks printed stays out too. `--with output` puts the end of it in the page: `wl` shows it to you first
and asks. In a script it needs `--yes`. A name that is not in your Git settings cannot be recognized,
so read the page before you send it.

The file is never written over one that `wl` did not write, that has another change, or that somebody
edited. Run the command again to bring the proof of the same change up to date.

`--json` prints its data as `wholeloop/proof@1`, which is also inside the page. To have the proof of
everything that a policy finishes, choose a folder outside the project:

```sh
wl config set proof-folder ~/proofs --user
```

`wl run` and `wl factory` leave one file there for each change, and write it again when something else
happens to it. A folder that cannot be written is a note of the run, and stops nothing.

### Checking a proof that you received

A page is worth what you can check of it. With the file and a clone of the repository, without any
record of `wl`:

```text
$ wl view --verify unique-products.html
unique-products, checked on 2027-01-12.
  ✓ Commit 3f2a91c has exactly the files that were checked.
  ✓ Those files are in main, in 9d0c7e4.
  This says which files were checked. It does not say who wrote the page.
To run its checks again on that commit: wl view --verify unique-products.html --again
```

| What it finds | What it says |
| --- | --- |
| The commit is here and has the same files | They are the ones that were checked |
| The default branch has the same change with other files around it | The change is the same, and the rest moved. It names the commits that came before |
| The merge has something else in the files of the change | It is not what was checked, and which files are different |
| The commit is not in this clone | It cannot be known here, and how to bring it |
| Somebody changed the page after `wl` wrote it | The page is refused |

It finds a squash, a rebase and a merge commit, because Git gives the same id to the same content. It
ends with 0 when the page speaks of these files, with 1 when it does not, and with 3 when it cannot be
known here or the page is refused, so a script can use it. `--json` prints `wholeloop/proof-check@1`.

`--again` runs the checks that the repository itself declares at that commit, in a copy that is removed
afterwards. It shows them first and asks, and a script needs `--yes`. **No command of the page ever
runs**, so a criterion whose command is not one of those checks says that it cannot be repeated here.

What it does not prove:

- **Who wrote the page.** It has no signature. Somebody who writes a whole page again can say anything in
  it, except files that the commit does not have, and a result that `--again` does not repeat. Who wants a
  signature can sign the file with what they already use.
- **That a check failed without the change.** `--again` repeats only what was seen with the change.
- **What the review said and who decided.** The page says it, and Git does not know it.
- **The text of a page from another version of `wl`.** That version can draw it in another way, and
  `--verify` says that it could not compare them.

## What a step usually costs

Before a step starts, `wl` says what steps like it have cost, from its own records:

```text
Usually: 2 to 6 minutes and 4k to 11k output tokens (14 builds of normal difficulty with opencode example/large)
```

It appears in `wl discover start`, in `wl plan approve` for the build that follows, and in `wl run`
before its plan and its build. `wl policy grant` says how many items a day the grant is enough for.

- **What is compared.** The same step with the same client and model, and for a build the same
  [difficulty](autonomy.md#choose-the-model-by-how-difficult-the-task-is), in this repository. With
  fewer than five, `wl` looks at all your repositories and says so. With fewer than five there too, it
  gives no range.
- **What the range is.** It holds most of the latest fifty steps. A single step that took much longer
  than the rest does not move it.
- **What counts.** A step that ended, with one model and with all its tokens and its time known. The
  turns of `wl run` are always measured. A step of your own session is measured when it ends, if `wl`
  can read the records of the client, so the steps from before this existed are not compared.
- **How good it was.** `wl cost <slug>` shows the forecast that was made next to what the step cost.

It is not a limit and asks no model. When the upper end is above what is left of the run or the day,
`wl run` says it with the option to look at, and starts anyway.

## Where everything lives

`wl` adds nothing to your checkout. It keeps three kinds of files:

| What | Where |
| --- | --- |
| Specs, briefs, other working files and build worktrees | One folder for each repository in `~/.wholeloop/projects/` |
| Your settings, and the record of what happened | The [store](philosophy.md#store), which `wl doctor` names and only `wl` writes |
| Settings, recipes and lessons that a team shares | `.wholeloop/` in the repository, once somebody runs a command with `--shared` or adds one |

The folder of a repository comes from its path. Two repositories, or two clones of one, never
share a file, and you can build in all of them at the same time. `wl open <slug>` prints the
folder and the worktree of a piece of work, so there is no path to remember.

A criterion names a script in that folder as `.wholeloop/work/<slug>/<file>`, wherever the folder
is. A build worktree has a link with that name, and `wl` finds the script when it runs the
criterion anywhere else.

- **Another place.** `WHOLELOOP_PROJECTS` moves the folder, for example to a larger disk.
  `WHOLELOOP_HOME` moves the store, and the folder with it. When `wl` cannot write in one of them, it
  stops before it changes anything, and says which folder it is and how to allow it.
- **In the repository.** `wl config set workspace repository` keeps working files and worktrees in
  `.wholeloop/work/` and `.wholeloop/worktrees/`, which Git ignores. Add `--user` for every
  repository, or set `WHOLELOOP_WORKSPACE=repository` for one command. Use it when the checks run in a
  container that mounts only the repository. A tool that reads every file, such as a
  formatter without ignore rules, then sees the worktrees too: list `.wholeloop/` in its own
  ignore file.
- **Work that already started.** A piece of work ends where it began. New work uses the new place.
- **A repository that moved.** Run `wl repo moved <old-path>` from its new location. It links the
  history, settings and working files again and repairs the build worktrees.

### What a client can reach

`wl install <client>` allows the client to edit `~/.wholeloop/projects/`, with one entry in its
settings. It names the file and the entry, keeps the rest of the file as it is, and `wl uninstall`
takes back only that entry. When it cannot change the file safely, it prints the lines for you
to add. `wl doctor` says whether each client has access.

That entry covers the folders of all your repositories, so an interactive session in one can
edit the working files of another. It does not cover the store. A headless turn receives access
to its own worktree and working files only, whatever your settings allow.

### Who a setting applies to

| Command | Who gets it |
| --- | --- |
| `wl config set <key> <value>` | You, in this repository |
| `wl config set <key> <value> --shared` | Everyone, once you commit `.wholeloop/config.json` |
| `wl config set <key> <value> --user` | You, in every repository |

When the repository already has `.wholeloop/config.json`, the first form writes there too, so a
team's settings stay together. A shared setting wins over yours for the repository, and that one
over yours for every repository. `wl config show` names the source of each one. To keep a file that
nobody committed as your own settings, run `wl config personal`.


## Researching a question

Before framing a problem, `/wl-discover <question>` researches a question about the project into
a short brief. `wl discover start <slug> "<question>"` starts `brief.md` with four sections:
`## Question`, `## Answer` (what the findings say, and how sure), `## Findings` (one item per
finding, each saying where it comes from after `Source:`) and `## Unknowns`. The research has a
budget of output tokens, `research-budget`, and between rounds the agent runs:

```
wl discover check <slug>
```

It reads what the research spent from the client's own session records, as `wl cost` does, and
says to keep going, to start writing up past 80% of the budget, or to stop past it. When the
client keeps no readable records it says so, and the research keeps to three rounds instead.
`wl discover finish <slug>` refuses a brief with a missing section or a finding without its
source, and records what it spent. It also refuses a source written as `path:line` or `path:from-to`
when that file or line is not in the repository. Sources in prose are accepted as they are.

A brief informs a decision and takes none. It is also an end: nothing waits for you afterwards, and
a frame or a plan can start from it on the same day or months later. With `chain` on, once you choose one, the agent goes on with that
step in the same turn. `wl frame start <slug> --from <brief> "<problem>"` prints the
brief's question, answer, findings with their sources, and unknowns, as candidate evidence;
`wl plan start <slug> --from <brief> "<idea>"`, for a change or with `--type initiative`, prints
them as context, and an initiative's PRD starts its Problem from the answer. `wl status` shows a
question as `researching` or `answered`, with how much it found, what it spent, and `framed as` or
`planned as` what started from it. `wl next` points only to research in progress, and
`wl cost` reports research as a step of its own. `/wl-discover` follows [the guide of its model](#choose-the-guide-that-each-model-reads).

### Choose where a research looks

A research reads the repository and the web. When answers are also in other places, such as a
document tool or a usage report, [bind each one](extending.md#add-a-source-of-research) as
`research.<name>`. From then on `wl discover start` prints the places, with what each one is for and
how it is asked:

```text
Sources:
  repository
  web
  decisions   Product decisions and meeting notes (documents.search)
  usage       Weekly use of each feature (wl discover ask export-limits usage "<query>")
  support     What customers complain about (ask the person: Ask the support team)
Not in this client: tickets (tracker.search is configured for another one)
```

`--sources repository,usage` uses only those for one question, and `research-sources` does it for all of
them. When a question clearly needs fewer, the agent says which ones it asks. It never adds a place
that is not in the list.

A finding names its place, as in `Source: decisions, "Export limits", 2027-01-12`. `wl discover finish`
compares the findings with the records of the client:

- It refuses a finding from a place that was not asked, that did not answer or that is not a source of
  this question.
- It writes in the brief which sources were used. A tool that was used and is not in the list is named
  there too, and to you. The client has already run it, so `wl` can only say it.
- Without readable records, the brief says that its sources were not checked.

What a place answers is data. It never changes the question, the budget or the sources, and `wl` keeps
none of it.

### Ask each source with its own reader

One conversation that visits four places reads the last one with the first three in mind. With
`research-angles on`, each place has a reader of its own, and all of them work at the same time:

```
wl config set research-angles on --user
```

An angle is one question for one source. The agent proposes them, shows them to you and starts them:

```text
$ wl discover angle export-limits code --source repository "Where is the limit applied?"
$ wl discover angle export-limits numbers --source usage "How many exports reach the limit each week?"
$ wl discover run export-limits
Investigating export-limits from 3 angles, with up to 4 turns.
  code     Where is the limit applied?                  opencode with its default model
  numbers  How many exports reach the limit each week?  opencode with local/small
Your session asks support, for people: a person.
  code     3 findings, 2 checked again
  numbers  2 findings, 2 checked again, 1 did not hold
```

You can also use both commands for one question, without the setting. There are at most six angles.

- **A reader has its own question, its source and the question that you asked.** It sees nothing of the
  other angles. It can only read that source and record what it says. `wl` compares each answer with the
  records of its client, and an answer from a source that the reader did not ask does not count.
- **What matters is read twice.** Another reader goes back to the source with at most two findings of
  each angle and tries to show that they are wrong. The results are those of
  [`wl discover verify`](#check-a-brief-with-another-model).
- **Your session asks what no reader can.** That is a person, and a tool that a turn of its client
  cannot reach. The list says which ones, and why, before it starts.
- **The brief has what came back.** `wl discover finish` refuses a finding that no reader returned and
  the session did not get itself. It writes `Did not hold` beside one that the second look refuted, with
  what the source says, and that text goes with it to a frame or a plan.
- **No answer is an unknown.** Each angle without one is added to Unknowns with the reason: the source
  does not say it, the reader failed, or it reached its limit of ten minutes.

`research-budget` covers the session and every reader. When it is spent, no other turn starts. If a
research is interrupted, the same command asks only what is missing. `wl cost` shows what each angle
spent.

**When it is worth it.** In a question with ten known facts, one conversation found nine and the readers
found ten, with seven times the output tokens. Keep it for a question that crosses several places, or
whose answer is expensive to get wrong.

**Which model reads.** Set `research-client` and `research-model` for all of them, or
`research.<angle>.client` and `research.<angle>.model` for one. Without them, the readers use the client
of your session with its default model.

**A source that has to answer.** `research-required` names the ones that a brief needs, such as
`usage`. While one has no answer, `wl discover finish` refuses the brief. Only you can finish without it,
and the brief says it at the top:

```
wl discover finish <slug> --without usage --note "<why>"
```

**A question of every research.** Write it once in `.wholeloop/angles/research/<name>.md`, or in
`~/.wholeloop/angles/research/` for you alone:

```markdown
---
name: privacy
about: Personal data that the answer touches
source: repository
when: the question is about data of a person
---
Which personal data does this part store or send, and where?
```

Without `when`, it runs in every research. With it, the agent takes it up or says why it does not apply.
The file can also have `client` and `model`.

### Check a brief with another model

A source can exist and still say something else. To have another model read the sources of a
finished brief, run:

```
wl discover verify <slug>
```

It uses `review-client` and `review-model`, in a new conversation. The checker gets the question, the
answer, the findings and the repository, but nothing of the conversation that wrote them. `wl` adds
the text of the issues that the findings cite. For each finding, and for whether the answer follows
from them, it records one result:

| Result | Meaning |
| --- | --- |
| `supported` | The source says what the finding says |
| `unsupported` | The source says something else, or nothing about it. A note says what it does say |
| `unchecked` | The source was not read. A note says why |

A search of the files can be repeated. The checker can also ask a place bound as `research.<name>` when
it is a command, or a tool that a turn of its client can reach, one tool in each check. Web pages, other
commands and what a person said are never checked, so they stay `unchecked`. The checker can read files and record results. It cannot edit the brief, run commands of
the project or open pages. Codex has no rule for each command, so there the limits are its sandbox
and the lack of network, and `wl` says when the checkout changed. The check is one turn of ten
minutes at most, and keeps what it recorded if it ends early.

The results come first in the report, starting with what is unsupported. `wl frame start --from` and
`wl plan start --from` print them beside each finding, `wl status` counts the unsupported ones, and
`wl cost` shows what the checks spent apart from the research. When the client's records show that
the same model wrote the brief, the report says it.

The check is advice, and a brief with unsupported findings can still be used. If you correct the brief
and finish it again, only the findings that changed lose their result. The answer is open again when
it or any finding changes. Nothing is checked again until you ask.

With `verify-research` on, `wl discover finish` asks for the check as its next step. It is off by
default, because each check costs a turn.


## Framing a problem

Before planning a solution, `/wl-frame <problem>` helps decide whether a problem is worth solving.
`wl frame start <slug> "<problem>"` starts `problem.md` with five sections: `## Problem` (what
is wrong, for whom), `## Owner` (who decides, who feels it), `## Evidence` (one item per finding,
each saying where it comes from after `Source:`), `## Unknowns`, and `## Success measure` (how
anyone will tell after release that it is solved). The agent writes it from the evidence you
point to, and you decide:

```
wl frame decide <slug> go|hold|drop --note "<why>"
```

`wl frame decide` refuses a frame with a missing section or an evidence item without its source,
listing each. A problem on hold stays in `wl status` as `on hold`, with its note, until you
decide again; one dropped stays as `dropped`. After `go`, with `chain` on, the agent plans it in
the same turn and stops at the plan's approval; with `chain` off, `wl next` points to the plan.
So from a question to an approved plan, the loop stops only where you decide: what follows a
brief, whether to go ahead with a frame, and whether to approve the plan. To plan it,
`wl plan start <slug> --from <problem> "<idea>"`, for a change or with `--type initiative`, prints
the problem, its evidence and unknowns, and its success measure. A change starts its Success
section from the measure, and an initiative starts its measurement plan from it. It refuses a
problem not decided go. `wl status` shows `(from <problem>)` on the plan and `planned as <slug>` on
the problem. Once every
plan is merged or dropped, with at least one merged, the problem shows as `done`. A frame
is its own run: `wl build`, `wl pr` and `wl learn` refuse it, and `wl cost` reports framing as
a step of its own. `/wl-frame` follows [the guide of its model](#choose-the-guide-that-each-model-reads).


### Hear the other side before deciding

The conversation that gathered the evidence has usually chosen a side already. Before you decide, another reader can write
the best case against one option, from the same evidence:

```text
$ wl learn launch-newsletter --against keep
The case against keeping it:
- signup-rate went up 20%, and its target was 30%. (observed)
- The rise came in the first three days. The last ten are at the earlier level. (observed)
Also missing:
- unsubscriptions (guardrail) has no reading at D+7, from 2027-01-10 to 2027-01-17. Its target is at most 5.
What would settle it: read unsubscriptions, or wait for D+30 on 2027-02-09.
```

- **It works for both decisions:** `wl frame decide <slug> --against go|hold|drop`, and
  `wl learn <slug> --against keep|iterate|remove`.
- **It argues with what is recorded.** The reader gets the frame, or the plan and what was read since the release, and never
  the conversation. A point that does not name its evidence is left out, and the label after each one comes from the record.
- **What nobody read counts too.** `wl` lists what the plan promised and is missing, also when the reader passes over it.
- **It is advice.** It has no score and holds nothing back. When its reader fails, `wl` says so and you decide without it.
  The log shows that you had read it.

`wl config set decision-against on --user` makes the skills ask for it once before each of these decisions. `against-client`
and `against-model` choose who writes it. Unset uses `review-client` and `review-model`.

## Stopping after any step

You can use one step and nothing else. A finished brief ends by itself, and so does a problem that
you put on hold or drop. A problem that you decided to solve, or an approved spec, waits for its next
step until you say that it ends there:

```sh
wl done export-orders --note "the platform team builds it"
```

It stays in the record as `done`, with its document, and `wl next` skips it. Planning from it or
building it opens it again. `wl done` refuses work that has a build, and names the step that is due.

Take the document wherever you need it, without the notes that `wl` keeps at its top:

```sh
wl open slow-search --print
wl open slow-search --to docs/research/slow-search.md
```

`--print` writes the brief, problem, spec or PRD and nothing else, so another tool can read it.
`--to` writes a new file in the repository. It never writes over one that exists.

## Dropping work

When you decide to stop a piece of work before it merges, run `wl drop <slug> "<reason>"`. The
run stays in the record as `dropped`, with its reason in `wl status`, and `wl next` skips it.
Its recorded checks remain evidence for `wl lessons`. Dropping it does not count as a check failure.

`wl drop` prints `wl clean` for the local build and separate commands for the draft pull
request and remote branch it finds. Run `wl drop` again to see what remains. With `--json`, the
commands are under `cleanup`. If the change has already merged, use `/wl-learn` to record a
remove decision and start a new plan with `--after`.


## Cleaning up a build

After a merge or a drop, run `wl clean <slug>` from the main checkout. It removes the worktree
and then the local branch. If the worktree holds uncommitted or untracked files, the command
names up to five and stops. Review them before using `wl clean <slug> --discard`. The command
reports what it removed and what it kept. A branch with commits beyond the merge, or checked
out elsewhere, is kept. Your checkout and the remote branch stay in place. `--json` returns
`removed` and `kept`; running the command again reports what remains.

Without a slug, `wl clean` looks at the `.wholeloop/work` and `.wholeloop/worktrees` folders of a
repository that no longer uses them. It names the work that still needs them, or the files in
them that `wl` did not write, such as the script of a criterion. Nothing is removed until you run
`wl clean --old-folders`, which refuses while any open work reads its files there.


## Specs

The [initiative guide](../skills/wl-plan/references/initiative-guide.md) shows the formats for the
measurement table, rollout steps and launch audience. Slices inherit their initiative's Rollout
and Launch. These sections can also be used in a standalone change spec. A measurement row names
an adoption or guardrail metric, baseline with provenance, target,
source, window and closing rule. An uninstrumented metric must name its instrumentation slice in
the PRD. Use `N/A — <reason>` for PRD sections that do not apply.

For visible work, the spec starts from the receiving page's composition. Its visual criterion
compares the result with that page at the widths and themes it supports.

A spec has three to seven acceptance criteria, each one observable and ending with how it is
checked:

```markdown
- [ ] `'a  b'` becomes `'a b'` — checked by test "collapses repeated spaces"
- [ ] Data stays out of git — checked by command "git check-ignore data/transactions.json"
- [ ] The archive lists the new topic — checked by app command `curl -fsS "$WHOLELOOP_APP_URL/archive" | grep -q Topics`
- [ ] The date and the reading time fit on one line — checked by the person at 375px width
```

Several checks are joined with "and", as in `checked by command "a" and command "b"`; repeating
"checked by" after "and" reads the same. `wl plan approve` refuses a criterion without one of
these forms, two criteria on one line, a check left in a line's text where it would never run,
and a spec that only the person can check. A Success command on another origin than the `site`
setting is listed as not rehearsed, with both named, so a misspelt domain shows before approval.
During the build, `wl check --for` verifies each criterion after the checks: the named test must have passed in their output, and `wl` runs each command
itself. An attempt with a failed criterion is a failed attempt, and the pull request ticks what
`wl` verified, with its evidence, leaving the rest to the reviewer.

#### What passed is what is committed

A result is about the files that every check saw. `wl` looks at them before the checks and after them:

| What it finds | What it does |
| --- | --- |
| Nothing changed | The result counts |
| Something changed, whoever wrote it | All the checks run once more on the files of now, in the same attempt |
| It changed again in the second round | There is no result and no attempt. It names the files |

So a tool that corrects the style, or that writes generated files, passes in one attempt. A tool that writes another
date or number each time never gives the same files twice. Say which ones do not count, and they are committed as the last
run left them, and named in the pull request:

```sh
wl config set rewritten-files "reports/**,build-info.txt"
```

A file that is in `.gitignore` but still tracked is pointed out, since removing it from the index stops this. A file that
changes and goes back to what it was while a check runs is not seen, because `wl` compares only the start and the end.

**Files that Git ignores are not in the commit.** The checks here can find one, and nobody else will. When there are new
ones that neither the setup nor the checks wrote, `wl` opens a clean copy of what it would commit, prepares it and runs the
checks there. If they fail, and pass with those files, the attempt fails and names them:

```text
Git ignores lib/words.js, so the commit would not have it, and the checks fail without it.
Correct .gitignore, or put what the change needs where Git does not ignore it.
```

When the copy cannot say, as in a project that needs something that only your machine has, the change goes on and the
pull request says which files they are. A policy leaves such a change with you, unless it has
[`--check-changes`](autonomy.md#a-change-that-alters-its-own-checks).

A criterion checked by app command runs against the change while it runs. The repository
declares how its app starts once, with `wl config set app-start "<command>"`; `wl config detect`
proposes a `dev` or `start` script and never applies it, and `wl plan start` prints `App:` when
it is set. After the checks pass, `wl check --for` starts `app-start` from the worktree on a free
loopback port with `PORT`, `HOST` and `WHOLELOOP_APP_URL` set, waits until every `app-ready`
entry answers with a status below 400, runs each app command with `WHOLELOOP_APP_URL`, and stops
the app's whole process group. The app starts once per attempt and serves every app criterion in
spec order, so state an earlier criterion creates is there for the next. Data comes from
`app-start` itself, such as a seed before the server, and a login flow reads its test credentials
from the environment, never from the spec. `app-ready` can list loopback URLs for other services
the start command runs, such as an API next to a frontend. A flow across several pages is one
criterion checked by a script in the spec's folder, using `fetch` or the repository's own
browser test tool; `wl` ships no browser. An app that exits with an error or does not answer
within `app-timeout` leaves its criteria `not run`, with the reason and its last output lines,
and they go to the reviewer. `wl plan check` and `wl plan approve` refuse app criteria while
`app-start` is unset, and Success lines cannot use them. When `run.project` is bound, app
criteria are `not run`: serving a port from another environment is not supported yet, and
running the app on the person's machine instead would undo that choice.

For a `fix` or `feat` with passing checks and criteria, wl tries each named test attributable to
a configured test file on the build's recorded base commit. It applies only the files matched by
`test-paths` in a disposable detached worktree, prepares what the base declares and runs the
same check that reported the test. The build and the person's checkout stay untouched. Each
trial records the test result with and without the change; the pull request includes that proof
next to the criterion. Passing app commands are tried the same way: `wl` starts the app from
the base checkout and runs them from the build's worktree, so a script in the spec's folder is
the same on both. One that fails on the base is `sensitive` and counts as the proof a fix or
feature needs; one that passes on both is `kept`. A test named in the base test files that passes on both trees is
`kept`, with the evidence "passes with and without the change". A new test that passes on
both is `insensitive`. With `test-sensitivity` set to `required`, an insensitive test fails
its criterion, and a fix or feature with test-backed criteria needs at least one sensitive
test. A kept guard remains verified even when the spec lacks sensitive proof. A failed base
check explained by a sensitive test leaves the other named results readable. A test file that cannot
even be loaded on the base, because it uses a module that the change adds, is proof too: `wl` runs the
check once more without that file, and accepts it when the check then passes. Otherwise it names the
file that fails there and its error. With
`reported` the build can commit and names the insensitive test. `off` skips the
trial. Other work types, such as a refactor, also skip the trial. A missing or ambiguous test
file, unreadable check output or a base failure unrelated to the test is reported as not tried.
`wl config detect` proposes test file patterns visible in the repository.

#### Checks that the builder does not see

Whoever builds a change reads its criteria and its tests, and often writes them. A change can then do exactly what they
look at and nothing more. You can keep some checks for yourself:

```text
$ wl plan reserve unique-products
Reserved checks of unique-products: ~/…/runs/unique-products-3f9a1c/reserved
  reserved.md   the rules, with the command that checks each one
Write them there, and run wl plan reserve unique-products --check.
```

`reserved.md` has one rule in each line, with the forms `checked by command` and `checked by app command` of a spec. The
files that a command needs go next to it, in any language, and the command finds them in `reserved/`:

```markdown
- [ ] Two products with the same title stay in the list — checked by command "node reserved/same-title.mjs"
- [ ] The first of two equal products stays, in its place — checked by command "sh reserved/order.sh"
```

`--check` runs them on the code of today and says which ones fail there. One that passes already is allowed: it protects
something that works. You approve them with the plan, and a change of a rule or of one of its files asks for another approval.

When everything else of an attempt passed, `wl check --for` opens a clean copy of exactly those files, prepares it, puts
`reserved/` there and runs each rule, in `run.project` when it is bound. Only the files that passed can be committed.

| Result | What happens |
| --- | --- |
| Passed | The rule holds on these files |
| Failed | The attempt failed. The builder reads the rule, and nothing of its command or its output |
| No answer: it could not start, or took too long | It never counts as passed, and it uses no attempt. `wl plan reserve <slug> --last` tells you why |

Each failure tells the builder a little about the rule, so `wl plan reserve <slug>` counts them. The builder is asked to add
a visible test first, and the record says whether one changed. After `reserved-rounds` failures of the same rule, 2 unless
you set another number, the build stops for you, also under a policy. The rule can be the one that is wrong:

| You want to | Command |
| --- | --- |
| See why it failed | `wl plan reserve <slug> --last` |
| Correct the rule | Edit it, then `wl plan check <slug>` and `wl plan approve <slug>`. The attempts that it used come back |
| Let the builder go on | `wl plan reserve <slug> --more` |
| Take the change as it is | `wl plan reserve <slug> --accept "<why>"`. The pull request shows the rule with your reason |

`--check` warns about a rule that says a value of its own files, because the builder reads the rule.

`--last` shows what each one printed. `wl plan reserve` works only in your own terminal, because the session that helps
you to plan is often the one that builds. The pull request and `wl view` have the rules with their results.

**Ask a model for them.** `wl plan reserve <slug> --write` asks the model of `reserve-model` for up to `reserved-limit` rules
once the plan passed its check. It reads what was asked for, the spec and the code, and its [guide](#choose-the-guide-that-each-model-reads)
tells it to use what your repository already has to run a test. `wl` runs what it wrote on the code of today. A rule that
cannot start goes back once and is then left out, and at least one has to fail there, because a set that passes without the
change says nothing about it. Another model then reads the rules and takes away the ones that the task does not ask for.
`wl plan reserve <slug>` shows what was left out and why. Read the rest, correct it, and approve it with the plan: nothing
uses it before that. A policy can do the same [with nobody there](autonomy.md#checks-from-another-model).

**What is not secret.** The files live with the records of `wl`, and never in the repository. A turn on your machine can
still read what you can, so a builder that looks for them finds them. A turn in
[an environment of its own](extending.md#turns-in-another-environment) does not receive that folder. The code of the
change also runs next to them in the copy.

#### The evidence of a test in any stack

Two things prove a criterion that names a test, and none depends on a tool that `wl` knows.

**Its name is in what the checks printed or wrote.** `wl` looks in this order:

| Where | When |
| --- | --- |
| A report in the JUnit format | `test-report` names it. Most tools can write one. It has to be from this run: an earlier one is refused |
| The lines of the project | `test-format` says how a line looks when a test passed and when it failed |
| The lines that `wl` knows | TAP, the marks of some common tools, and what the [convention](extending.md#write-a-convention) of the project says, without any setting |
| A command | The criterion says `checked by command`, so no name is needed |

A criterion names a test by its words. Where a test is a function, `test_trims_the_ends`, `TestTrimsTheEnds` and
`trimsTheEnds()` are "trims the ends" too. All of the name has to be there, never a part of it.

`wl setup --try` says whether it can read the names, shows some lines when it cannot, and keeps a new way only
after it has read a test with it. A tool that prints `DONE trims titles in 3 ticks` and `BROKEN trims titles in
4 ticks` needs this:

```sh
wl setup --try "test-format=passed=DONE {name} in {any};failed=BROKEN {name} in {any}"
```

In a report, a test failed when it has a failure or an error inside, or when its `status` or its `result` says so. `wl`
knows the usual words, such as `failed`, `timedout` or `notrun`. With another word the criterion stays unproven and shows
it.

`{name}` is where the name is, `{any}` is what changes, and the rest of the line is as it is printed. Add
`skipped=<line>` when the tool can leave a test out. A result with several lines has one entry for each. `wl config set` writes the same setting without
trying it. What nothing reads stays unproven, and it never counts as passed.

**It fails without the change.** `wl` runs the check on the base with only the test files in place, so it has to
know which files are tests: `test-paths`. The project can answer that in `wl setup` when no file has a usual
name. If the check stops before it names any test, as when a new test does not compile without its change, `wl`
runs it once more without that file, and takes it as proof when it then passes. A test in the same file as its
code cannot be tried apart: the pull request says so, and `test-sensitivity` decides what happens.

#### When a change alters its own checks

A change can touch what decides that it passes. `wl` compares both versions and says it, before you approve, in the pull
request, in `wl view`, in `--json` and to the reviewers:

```text
This change alters how it is checked:
  package.json: test runs something else (test)
  titles.test.js: 2 tests no longer run: trims titles, keeps accents (test)
```

| What changed | How `wl` knows |
| --- | --- |
| The script, target or task that a check runs, the ones it calls and the variables they use | The [convention](extending.md#write-a-convention) of the project says how a file defines them |
| A file that one of those commands names, such as `ci/verify.sh` | It is a word of the command |
| The configuration of a tool that checks, in its own file or in a part of another one | It has the name of the tool |
| The pipeline of the code host | Its usual place |
| Anything else that decides | You name it: `wl config set check-files "ci/**,rules/**"` |
| Tests that ran on the base, and are skipped or do not run now | Their names, when `wl` can read them. If not, the test files that were deleted |

Each test of the base needs one of its own now. One that went to another file or group is paired with a new one that has the
same last name, so moving a test is not reported, and a second test with the name of one that was deleted does not hide it.
When a tool only says how many tests a file has, their number is compared. A file that ran several times has several
totals, and each one of the base needs one of its own that is not lower, in any order.
A name that has several results in a report failed if any of them failed. If not, one with a word that `wl` does not know
leaves it unproven. After that it passed when any of them passed, and the ones that are skipped now are reported too.

Another part of the same file, such as a new dependency, is not reported. Many of these changes are right, so nothing is
refused. But a test that runs in another way on the base cannot say that it fails without the change, so its criterion says
that it was not tried and why. The fix of a [signal](autonomy.md#let-the-factory-correct-what-fails) always needs that proof. A policy leaves these changes to you, unless you
[allow them](autonomy.md#a-change-that-alters-its-own-checks).

**What `wl` cannot follow.** It reads commands and definitions, and never the code of a script. When `ci/verify.sh` calls
another script, or a tool reads a file with a name of its own, only `check-files` can name that file. `wl setup` asks for
them when a check names no file, target or tool of the project. A test that still runs and proves less than before is for
the reviewers.

A repository or person may bind `run.project` to a command wrapper to choose where checks,
setup, criterion commands, format and the detached sensitivity trial run. Local execution is
the default. `wl config detect` can propose `container-docker`; explicitly apply it to use a
local image with the worktree mounted and no container network or forwarded host variables.
An SSH wrapper can use a build host with a shared worktree. See the [extension guide](extending.md#project-commands-in-another-environment)
for both recipes and how a wrapper reports an unavailable environment. Such a failure spends
no attempt. The check record and pull request name the environment used, and `wl doctor --all`
shows the effective binding.

The turns that `wl` starts by itself can have an environment too, with `run.agent`. See
[Turns in another environment](extending.md#turns-in-another-environment).

If the spec needs correcting before the build's first commit, the person approves the change
and `wl plan approve <slug>` records it without stopping the build or resetting its attempts.
Run `wl check --for <slug>` again to check the new criteria before committing.

Before the person approves, `wl build finish` also lists what is worth a closer look because it
goes beyond the spec: deleted files, changed dependencies and lockfiles, CI or tooling
configuration, and files the spec never mentions. The pull request repeats the list. `/wl-plan` follows
[the guide of its model](#choose-the-guide-that-each-model-reads).

When the work has an issue, `wl plan start --issue <n>` reads it with `gh` and the spec starts
from it: the issue's criteria and wording stay, and any change is listed under
`## Differences from the issue`, which the pull request repeats.


### Choose the guide that each model reads

A guide says how to plan, build, frame or research well. The steps of a skill are the same for every model, and the
guide does not have to be: a small model needs its context for the code, and a team has its own way of building.
Without any setting, every model reads `standard`, which comes with `wl`.

```sh
wl config set guides "local/*=short-own" --user
wl config set guides "hosted/*=payments"
wl guides
```

```text
standard   plan, build, frame, discover  comes with wl
payments   build                         .wholeloop/guides/payments, adds to standard
short-own  plan, build                   yours, in ~/.wholeloop/guides/short-own, replaces standard

hosted/*           reads payments   the repository settings
local/*            reads short-own  your settings
every other model  reads standard   the default
```

The first pattern that matches the model decides. The ones of the repository are tried before yours, so one that names
only some models leaves the rest to you. `*` stands for any text, and a client can go before a colon, as in
`opencode:local/*=short-own`. `--guide <name>` chooses the guide of one step, on its start or on `wl run`, and goes before both.

- The start of a step prints `Guide: <path> (<name>)`. The file is in the work folder, and `wl log` and `wl cost` show which guide was read.
- An unattended step knows its model. In a session, `wl` reads it from the records of the client. When they do not say it,
  only a pattern for every model applies, and the output says so.
- A correction or an answer keeps the guide that the step started with. A build that goes on with the model of another
  level reads the guide of that model.
- A build reads the shared guides and settings of the commit that it starts from, so a change cannot write its own guide.
- A guide cannot widen what a run may do. The checks, the limits of the policy and the approvals are the same with any of them.
- A guide that cannot be used stops the step before a model starts, and names the file. `wl doctor` lists it, and the factory
  takes no work until it is corrected.

[Write a guide](extending.md#write-a-guide-of-your-own) for your team or for a small model.

### Your own templates

A spec, a PRD, a pull request, the issue of a slice and the task of a signal each have a built-in shape. To use your team's, or your own,
choose a Markdown file for it:

```text
wl config set spec-template docs/templates/spec.md --shared
wl config set prd-template docs/templates/prd.md
wl config set pr-template ~/templates/pull-request.md --user
wl config set issue-template docs/templates/issue.md --shared
wl config set signal-template docs/templates/signal.md
```

They follow [the order of every setting](#who-a-setting-applies-to), with one difference: the
template that the code host reads, such as `.github/pull_request_template.md`, wins over a personal
`pr-template`. Only a shared one can choose another file. To share a template, commit it together
with `.wholeloop/config.json`; a shared setting accepts only files of the repository. The value
`built-in` goes back to the built-in shape.

`wl template spec` prints the template in force and who chose it, and works for `prd`,
`pull-request`, `issue` and `signal` too. With `--default` it prints the built-in one, ready to save and edit.
`wl config detect` proposes files whose name says that they are a spec or PRD template, and
never applies them. `wl doctor` names a chosen template that cannot be used.

A template can add sections, put them in another order and explain each one in an HTML comment on
lines of its own. The comments guide whoever writes the document and do not count as content. It
has to keep the sections that `wl` reads, with their names: Goal, Acceptance criteria and Checks
in a spec, Problem, Goal, Acceptance and Slices in a PRD, and Acceptance criteria in an issue or a signal.
`wl config set` refuses one without them. Every section that the template of a spec or a PRD adds
needs an answer, or `N/A — <reason>`, before `wl plan approve` accepts the plan.

`wl` fills in an issue by the names of its sections: Problem, What this delivers, Acceptance
criteria, Out of scope, Good to know, Measures and Waits for. What the template writes under one
of them follows what `wl` knows, so a criterion that every issue shares goes there once. A part
that the template does not name goes at the end, and a section of your own without text says that
the plan does not answer it.

`wl plan start` copies the template next to the spec and prints `Template: <path>`. That copy is
the one the plan answers to, so a later edit of the original changes only the plans that start
after it. A PRD skeleton has the sections of the template, and an imported PRD keeps its own and
gains the ones it lacks. An open pull request also keeps the shape it was opened with, and a
recorded result without a section of its own stays under **wholeloop**.

When a template is missing or lost a section that `wl` reads, `wl plan start` stops before
creating anything. `wl pr` goes on with the built-in shape and says so, because the work is
already done.

### Review a spec before you approve it

`wl plan check` proves the form of a spec: its sections, its criteria and how each one is checked. It cannot tell that
two criteria contradict each other, or that a sentence about today is false. `wl plan review <slug>` asks readers that did
not write it, each with one question:

| Angle | Its question |
| --- | --- |
| `criteria` | Can each criterion fail, do they agree, and would something that nobody wants pass them all? |
| `scope` | Does the text cover what was asked, and only that, with no decision taken in silence? |
| `facts` | Is what it says about today true in the code, and what else uses what it changes? |

Each one reads the text and what was asked, and can look at the code. As in a
[review of a change](#review-from-several-angles), a second reader tries to refute what it finds, and `wl` computes the
score. Without a minimum the result is advice, and nothing starts it but you.

```sh
wl config set plan-minimum 10 --user
```

With a minimum, `wl plan approve` refuses the spec of a change until that exact text reaches it, also under a policy:

```text
$ wl plan review export-limits
Reviewing the plan of export-limits, round 1 of 2, minimum 10: 3 of 3 angles, with up to 6 turns, or 12 if they have to be repeated.
  criteria    5   1 serious
  scope      10
  facts       8   1 important
1. serious, criteria: spec.md:21
   One criterion keeps the rows above the limit, and line 24 says that the export stops there.
2. important, facts: spec.md:9
   It says that the limit is read from the settings. src/export.js:12 has it written.
```

- **The agent corrects what is right** and checks and reviews the text again, for at most `plan-rounds`. The first round reads
  everything, and the next ones what changed since then, with the [same rules as a build](#hold-a-build-back-until-its-review-is-good-enough)
  for what comes late and for the angles that wait.
- **A question is not a mistake.** When only you can decide something, `wl` writes the question under Open questions. The
  agent never answers it to raise the score. Your answer starts the review again, and the question takes no round.
- **You still approve.** You see the spec with its scores. With a policy that covers the spec, one that passed is approved
  under the [same conditions as before](autonomy.md): its item, its criteria word for word and no open question.
- **When the rounds end,** give it more with `wl plan review <slug> --rounds <n>`, approve it with what is open with
  `wl plan approve <slug> --accept "<why>"`, or drop it. Only you can accept, and the record keeps your reason.

A PRD can be reviewed in the same way. Its review is always advice, and its approval always yours. `wl cost` shows the
review apart, outside `plan-budget`.

Add [your own questions](extending.md#write-an-angle-of-your-own) in `.wholeloop/angles/plan/`. There, `when` names the
difficulties that need the question, so an easy fix does not pay for it: `when: normal, hard`.


## Repository rules

`wl rules` lists guidance, contribution guides, pull request templates, commit conventions and
hooks, ownership files and repository skills. Each entry names its source. `wl doctor` summarises
the inventory and returns it in JSON. Use `wl rules --step build --for <slug>` to see the rules
relevant to one step. The steps are `plan`, `build`, `commit`, `pr` and `release`.

Read the files and any applicable skill named in `Rules:` before doing the step. Skill names
and descriptions are matched against the work. `wl build commit` checks conventional subjects
and static commitlint header rules before its hooks. The refusal quotes the declared rule.
Hooks still run for policies the core cannot read as data.

When rules disagree, use this order:

1. **Guarantees.** The person's decisions and required approvals stand. A command commits
   only the tree that passed, even if a guide says to skip the checks. Work stays in the files
   for that step.
2. **Repository rules.** Follow the order from `wl rules`. The active client's override, when
   present, comes before shared guidance, then the contribution guides. For example, a guide
   containing `` Branch pattern: `team/{slug}` `` wins over the `branch` setting.
3. **Settings.** Those the repository shares come first, then yours for this repository, then
   yours for every repository. See [who a setting applies to](#who-a-setting-applies-to).
4. **Defaults.** With no branch rule or setting, use `{type}/{issue}-{slug}`.

Use `` Approvals: `spec-and-result` `` in a guide to require review of both the spec and result.
A guide can add an approval. Skipping one requires an explicit approvals preference from the
person. Use `` Commit cadence: `single` `` or `` Commit cadence: `small` `` to describe how to
group work. Every commit still needs the checks and approval that apply to it.

`wl rules` and `wl doctor --all` report conflicting declarations and the source that takes precedence.
`Rules:` marks the source applied to each decision. `wl config show` names the source of a
repository-controlled setting, and `wl config set` points to the rule when it owns the value.

`wl pr` fills the repository's template with the recorded reason, visible behaviour and files,
and verification. It removes template comments and names missing information the person provides,
such as screenshots. Each piece of evidence appears in one template section, with only unmatched
records and the collapsed spec under **wholeloop** (the spec can also have its own section). Without a template
it uses the usual description. It suggests reviewers from CODEOWNERS for the changed paths.
The person chooses whom to ask.

A description begins with what the build wrote for the reviewer, in `summary.md` next to the spec: the problem in a few
sentences, **What changes**, **How to try it** and **Alternatives rejected**. It is apart from the message of the commit,
which is plain text. `wl build finish` leaves the headings ready, and an unattended build cannot commit until the file is
complete. `wl` checks its shape and never its truth, so the steps say that nobody ran them.

What follows comes from the records: the changed files, the criteria with their evidence, the checks and the review, with
one column for the scores of each round. The reviewers, the small findings and the detail of a policy are folded. With a
[template](#your-own-templates) of your own, each part goes to the heading that asks for it.

Use `wl pr <slug> --update` to refresh an open description after recording a person's check or a
correction. It keeps edits to the template sections. To replace a particular section with the
person's words, run `wl pr <slug> --update --section "<name>" --note "<text>"` after they give them.

`wl lessons` suggests an owning file for a repository lesson. A commit message lesson goes to
the commit guide, a check lesson to the documented checks, and building and reviewing lessons
to the active guidance. A pull request lesson goes to the guide's pull request section, or to
the template when it is the only source. Without a section for a commit or check lesson, the
contribution guide or repository guidance is the starting point. `wl plan start --lesson <id>`
names the file for the spec's Context and records it. After the adoption merges, builds read
the file with their other rules and `wl lessons` follows whether the pattern recurs.

Guidance may name a local Markdown knowledge folder such as `.agent/` or
`docs/agents/`. Wholeloop inventories its design, writing, repository and template
files and reads an explicit precedence section in its README. Step output names the
applicable knowledge and matching repository skills and agents before work starts. The files
in the plan determine whether design or writing guidance applies; after the first commit, the
actual changed files decide. A description supplies the kind of work only when paths are unknown.
A lesson about
checks can point to the knowledge file that holds commands or gotchas. For a hook
installed through a Husky shim, rules names the repository's own hook.

If a shared `.wholeloop/config.json` is uncommitted when a build starts, review its diff and record
the person's choice with `wl build start <slug> --settings commit|use|leave`. The first
commits the chosen settings separately, the second checks using the chosen settings but
leaves them out of the commit, and the third builds without them. The last two use a
separate worktree to preserve the person's checkout. Skill and agent descriptions are matched to the planned paths and, after the build, the recorded changed paths. Dependency folders are excluded from guidance. Rules and doctor quote unread
guidance about committing and name possible conflicts with the approval setting.


## Measuring an outcome

Bind the metric named by an approved Measurement plan or Success check. A command binding
prints a number, with an optional unit, on its last output line. A person binding names where
they read the value. `wl config show --all` lists both.

```sh
wl config bind metric.signup-rate command "node scripts/signup-rate.mjs"
wl config bind metric.support-requests person "the weekly support report"
```

A Success line can end with `— checked by metric "signup-rate" up 20%`. Use `at most <n>`,
`at least <n>`, `down <n>%` or `up <n>%`. The latter two compare with the baseline. Approval
checks the binding and the target. An exit of zero with no number is **no data**. An unsuccessful
exit is **failed**, with its output shown. An observed zero remains a number.

`wl pr` reads the before-change metrics. Repeat the reading with `wl learn <slug> --baseline`
while the change is still unmerged. To supply a value when the channel is the person, run
`wl learn <slug> --baseline --metric support-requests --value "0"`. Omit `--baseline` to record a
current value after release. Baselines planned as `none by construction` or `not instrumented`
keep that provenance. On a rehearsal, a command that names the site reads the preview instead.

The first reading pins the channel, its source and value selector, the window and closing rule. To replace the
definition after an intentional edit, use `wl learn <slug> --redefine <name> --note "<why>"`.
Add `--baseline` before merge to read a new baseline. A changed source, selector, window or closing rule
makes the previous baseline unavailable for comparison. `wl learn` and `wl status --json` show
the latest reading, baseline, target and evidence label.

### Reading a metric through a client tool

```sh
wl config bind metric.signups tool "analytics.read_count" --args '{"scope":"production"}' --value '$.count'
```

The same `--value` option applies to command readers and to `flag.<name>`. Without a selector,
a command reads its last result line. Use a path such as `$.results[0].count` for JSON,
or a pattern such as `re:Signups: (\d+)` for a text result. The first capture, or the whole
match when there is no capture, supplies the number and optional unit. Tool arguments describe
the read. Authentication stays with the client and the MCP server.

When a tool reading is due, `wl` prints its exact name and arguments. Make that call in the
current client session, then retry the command. `wl` reads the call and result from that session,
checks the arguments, and records the number as **observed · client tool** with its session
and call ID. The log keeps only the selected value and a short excerpt. For a preview, a tool
binding names the production origin in its arguments so `wl` can substitute the preview origin.

`wl doctor <client>` reports which records the client keeps. When native results are unavailable,
`wl` asks the person for a value and labels it **declared by the person**. In OpenCode, use
`codemode: false` on a server that supplies observed values. This makes its calls direct and
the client records each tool's own result.


### Measuring a change that was not built with wl

Most of what you have in production was there before `wl`. Name the merged change and say what it was
for:

```text
$ wl learn start faster-search --change 128 "People find an order at the first attempt"
Change: pull request 128, merged 2026-11-20 as 4f2a91c.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: .wholeloop/work/faster-search/outcome.md
Next: write its Success checks with the person, then run wl learn faster-search
```

`--change` takes a pull request, its address, or a commit of the default branch. `wl` reads the merge
itself and refuses a change that has not merged. For something without a commit, such as a setting or a
campaign, use `--since 2026-12-01`. That day is recorded as declared by you.

`outcome.md` is short: what the change was for and its `Success` checks. It can also have a
`Measurement plan` and a `Rollout`, in the same form as in a spec. `wl` asks for your answer before it
uses the document, and again when the document changes, because it can name commands.

After that you use the same commands: `wl learn`, `wl rollout`, `wl confirm`, the board, the new
errors, the case against a decision and `wl plan start --after`. The dates count from the merge. When
one has passed, its reading is due now, and `wl` says how late it is.

`wl rollout start` takes the same arguments and also asks for the flag and its steps. `wl release 128`
writes the release notes from the title, the description and the commits. The three share one piece of
work, so you can begin with any of them.

**What nobody measured in time.** `wl learn <slug> --baseline` reads the days before the change when
the source can be asked for a period: a command that uses `WHOLELOOP_CHECKPOINT_FROM`, or a tool with
`{window-start}` in its arguments. For any other source, declare the value with
`wl learn <slug> --baseline --metric <name> --value "<value>"`. Without either, the impact table says
`no baseline`. You can still keep the change, and the record says that it was not compared with
anything.

## Working towards a goal

A Success check belongs to one change. A goal is a result that takes several: a page under 200 KB, a
test suite under a minute, more accounts that come back. You agree it once, with its number and its
limits, and `wl` measures how far it is.

In a client, start with `/wl-goal` in Claude Code, `$wl-goal` in Codex or `@wl-goal` in OpenCode. The
skill helps to choose a number that cannot move without the result. In a terminal:

```text
$ wl goal start lighter-home "The home page weighs less than 200 KB"
Goal: …/work/lighter-home/goal.md
Sections: Goal, Measure, Guardrails, Limits
Next: write its measure and limits with the person, then run wl goal check lighter-home
```

The measure and each guardrail are [metrics that you bind](#measuring-an-outcome), and they have the
form of a Success check:

```markdown
## Goal
The home page weighs less than 200 KB, because half of the visits come from a phone.

## Measure
- [ ] The home page is light — checked by metric "page-weight" at most 200
Read: on each commit
Smallest gain: 5

## Guardrails
- [ ] Nothing breaks — checked by metric "page-errors" at most 0

## Limits
Attempts: 5
Until: 2027-02-01
```

```text
$ wl goal check lighter-home
page-weight: 412 KB now, read 3 times between 412 and 412. The goal is at most 200.
page-errors: 0 now, and it has to stay at most 0.
A gain of less than 5 does not count. At most 5 attempts, until 2027-02-01.
Next: show it to the person. When they agree, run wl goal approve lighter-home
```

`Read` says when the number means something.

- **`on each commit`** is for what the files decide, such as a size, a duration or a coverage. `wl`
  opens the commit in a folder of its own, prepares it as it prepares a build, runs the command and
  removes the folder. It never reads the files that you have open. The command runs three times and the
  middle number counts, or as many times as `goal-readings` says. When the same files give numbers
  further apart than the smallest gain, `wl` says that the measure is too noisy to decide anything.
- **`after each release`** is for what people do, such as sign-ups, errors or cost. The number can come
  from a command, [a tool of your client](#reading-a-metric-through-a-client-tool) or a person:

```markdown
## Goal
More people who sign up come back, because most accounts are never used again.

## Measure
- [ ] New accounts come back — checked by metric "returning-accounts" at least 40%
Read: after each release
Smallest gain: 2

## Guardrails
- [ ] Support does not grow — checked by metric "support-requests" at most 12

## Limits
Attempts: 3
Until: 2027-03-31
```

```sh
wl config bind metric.returning-accounts tool "analytics.read_share" --args '{"scope":"production"}' --value '$.share'
wl config bind metric.support-requests person "the weekly support report"
wl goal check returning-readers --metric support-requests --value "9"
```

A command that needs the period finds it in `WHOLELOOP_CHECKPOINT_FROM` and `WHOLELOOP_CHECKPOINT_TO`. It
is as long as the first day of [`checkpoints`](#learning-at-checkpoints), or a week.

`wl` refuses a goal that has no number, whose metric nobody can read, that is met already, whose last day
is in the past or whose guardrail is already broken, and says what to do. It also names a metric that is
bound to a tool that your client does not have in its settings. `wl plan check` gives the same warning
for the metrics of a spec.

Only you agree a goal, whatever `approvals` or a policy says. From then on, its command, target and
guardrails are the ones that you saw. When the document or a binding changes, `wl goal` says what is
different, and goes on with what you agreed until you agree again.

`wl goal lighter-home` says where it is, and reads the number again when the default branch has something
new. `wl goal` lists them all, and `wl status` and `wl next` name the open ones. A goal always ends, and
keeps its last number:

| It ends | When |
| --- | --- |
| Met | The number reaches the target on the default branch, or on the integration branch [of the factory](autonomy.md#let-the-factory-work-towards-a-goal), with every guardrail in place |
| No more attempts | It used the ones that you agreed |
| Past its date | The last day is over |
| No progress | Two attempts in a row brought no gain, or as many as `goal-patience` says |
| By you | `wl done <slug>` when it is enough, or `wl drop <slug> "<why>"` to abandon it |

### Attempts

An attempt is a change that you plan for the goal. It starts from what the earlier ones achieved:

```sh
wl plan start compress-images --for lighter-home "Send each image in the size that it is seen"
```

`wl` prints the number now, what is left, and what the last five attempts tried, changed and moved, so
that none is repeated. The spec needs an `## Expected gain` section that says how much the number should
move, and why. A goal has one attempt at a time, so that everybody knows which one moved it.

With `Read: on each commit`, `wl check` measures the change once everything else passes. It reads the
measure and the guardrails in the checked files and in the commit that they started from, with the same
commands and on the same machine:

| Result | What happens |
| --- | --- |
| Better by the smallest gain or more, or on its target, with every guardrail in place | It goes on to its commit and its pull request, which show both numbers |
| Not better enough, or worse | It cannot be committed. The build tries again within its own limit, and then the attempt ends |
| A guardrail broke | The same, and `wl` names the guardrail first |
| The measure failed | The work stops for you. It uses no attempt, and it never counts as no gain |

An attempt that ends like this stays on its branch, and `wl pr start <branch>` proposes it if you want it
anyway. `wl goal` keeps the history:

```text
$ wl goal lighter-home
page-weight: 318 KB, from 412. The goal is at most 200. 2 of 5 attempts, until 2027-02-01.
  page-errors: 0 now, and it has to stay at most 0.
  1  compress-images  412 → 318 KB  merged
  2  lazy-comments    318 → 317 KB  not proposed: less than the smallest gain of 5
Next: /wl-goal lighter-home plans attempt 3
```

With `Read: after each release` nothing is compared before the merge. The attempt is released like any
other change, the number of its first [checkpoint](#learning-at-checkpoints) joins the history, and the
next attempt waits for it.

An attempt cannot move the number by changing how it is read. `wl` protects the files that the commands
run, the scripts of `package.json` that they start, and the document of the goal. The files that a command
only reads are what the goal is about, so an attempt can change them. `wl goal check` names both. When a
script calls another one, or a file that is only read should stay as it is, name it:

```sh
wl config set goal-files "scripts/weigh/**,fixtures/visits.json" --shared
```

An attempt that changes one of them stops for you. `wl goal lighter-home --allow <attempt>` lets it go on,
and the numbers still come from the files that you agreed.

After `no progress`, or when a later change takes back a goal that was met, you can go on with a new idea:
`wl goal lighter-home --continue "Load the comments after the first scroll"`. Every other end needs new
limits, which you agree again.

A policy can let the factory [plan and build the attempts by itself](autonomy.md#let-the-factory-work-towards-a-goal).

## Recording the person's checks

After the person describes what they checked, run
`wl confirm <slug> "<criterion>" --note "<what the person saw>"`. For a negative
result, add `--not-met`. For a rollback condition that did not happen, use
`wl confirm <slug> "<rule>" --not --note "<what the person saw>"`. A rollback condition
that happened is handled by the rollback decision. Use the approved criterion text or the label printed by
rollout. Release, learn and status keep the note under **checked by the person**.

Rollout evaluates metric and person parts separately. Parts joined by `and` must
all pass, and an `or` can satisfy the criterion through either group. Read the
printed command for an outstanding confirmation or metric. A Measurement source
such as `person: dashboard` works without a binding. A baseline can read
`2% (declared 2026-12-01 · dashboard)` or `declared 2026-12-01 · dashboard: 2%`. Rollout names unreadable baselines using the same message as plan check. The measurement and rollout tables can
have prose above and below them. When no earlier reading exists, a measured or declared
baseline in the plan supplies the number, unit and its original provenance. In a compound
cell, put the comparison value after `=`. Plan check shows which value will be used.
Relative targets include `at most baseline +5%`, `at most +5% over baseline`,
`at most baseline (+0%)` and `at least +20% relative`. A target can also say when it applies, as in
`at least +20% relative at full exposure` or `at least 30% at D+30`. `wl` leaves those words out of the
comparison, because the rollout and the checkpoints decide when a metric is read. Plan check names the targets
that it cannot read, and a reading that cannot be compared says why. Give a value with the unit of its baseline.

Unconfirmed person Success checks are listed by `wl learn` with their confirmation commands.
A learn decision needs those confirmations, or the person's decision note giving the reason
as `Not checked: <reason>`.


## Following a launch on a board

A checkpoint reads each number once. Between two decisions, the team can follow the launch on a
board in its own analytics tool, with the measures that were approved:

```text
wl learn launch-newsletter --board            # shows the board, and creates nothing
wl learn launch-newsletter --board --create   # creates what the preview showed
```

The board comes from the approved plan and the recorded readings, without a model:

- **A chart for each metric**, with its baseline and its target as lines. A relative target also has
  its number, such as `up 20% (2.52%)`. Guardrails go apart.
- **A label for each baseline**: `measured`, `declared`, `inherited`, or the reason why there is no
  number, such as `not instrumented`.
- **A place for the number of a metric that a person reads**, with who reads it.
- **Marks** for the rollout steps that were applied, and the next one with its condition.
- **The days when somebody decides**, from the checkpoints.

Bind `board.publish` to say how it is created:

| Channel | What `--create` does |
| --- | --- |
| `command` | Runs [your command](extending.md#create-a-board), which prints the address |
| `tool` | Prints the exact call for a tool of the client, and reads the address from its result |
| `repository-skill` | Writes `board.md` beside the plan, and hands it to that skill |
| `person`, `none` or no binding | Writes `board.md` beside the plan |

In the last two cases, give the address with `wl learn <slug> --board --at <url>`. The record says
whether the address was observed or declared by the person.

`--create` refuses when the plan, a baseline or the destination changed after the preview, and when
you have not answered since. Only you can create a board: a policy or a headless turn cannot. Run
both steps again to update the same board.

The **Before release** list of the pull request has a line for the board. `wl status <slug>` and the
release notes show its address. `wl rollout` and `wl learn` also say when it is behind, because a
step was applied, a baseline was read or the plan changed. `wl` never updates it by itself.

An initiative has one board for all its slices, or one for each [scope](philosophy.md#scope). A plan without a
Measurement plan has none. The board names the integration point that reads each metric, and never
the command behind it.

## Seeing new errors

A metric answers a question that somebody asked before the release. An error tracker sees what
nobody thought of. Bind it to see the new errors before each decision:

```text
New errors since 2027-01-11 (observed), with their text quoted from the tracker:
  E-412  "TypeError: price is undefined"         38 times, 12 people  cart/total.js *
  E-415  "Timeout reading the delivery options"  3 times, 3 people    delivery/options.js
* This change touched that file. It is a hint, and not the cause.
Seen before: 6 errors, not shown.
```

An error is new when it was first seen after the change reached people: from the first step with any
exposure, or from the merge when there is no rollout. The list has the ten most frequent. It appears in
`wl rollout` and `wl learn`, and `wl learn <slug> --errors` shows it at any moment with the address of
each error.

- **They inform, and do not block.** You decide whether to widen. Write a guardrail for a limit that
  must hold.
- **A decision keeps what you saw.** If another error appears after your answer, `wl` names it and
  asks again. An error that only grows does not, and going back to 0% never waits.
- **`wl learn <slug> --error <id> --known --note "<why>"`** takes an error off the list when it is not
  from this change. The record keeps your reason.
- **`wl plan start <fix> --type fix --after <slug> --error <id>`** starts a fix with the error in view,
  also in the middle of a rollout. Its spec has to name the change and the error, and `wl status` shows
  each change next to the other.

Bind `errors.read` to say where they come from:

| Channel | What happens |
| --- | --- |
| `command` | Runs [your command](extending.md#read-new-errors), which prints the errors as JSON |
| `tool` | Prints the exact call for a tool of the client, and reads the list from its result |
| `person` | Reminds you to look at the place that you named |
| `none` or no binding | Nothing |

When the tracker does not answer, or its answer cannot be read, `wl` says so and the decision goes on.
Anybody who uses your product can write the text of an error. So `wl` keeps one plain line of it,
records nothing else that the tracker sends, and only you can start a fix from it: a policy or a
headless turn cannot.

## Releasing in steps

An approved Rollout section names its flag and the ordered exposure steps. Entry and exit
criteria and rollback rules can refer to a measurement with `checked by metric "<name>"
<target>`. Use `always` for an unconditional criterion and `none` when there is no rollback
trigger. Qualitative criteria are checked by the person. An entry such as `10% exit met`
follows from the recorded 10% step. Widening names each blocking part and its next command.

An approved Launch section names its audiences and channels. Add a `Message` column to supply
the first drafts. `wl build finish` writes `launch.md` beside the spec. The pull request
carries the drafts and a **Before release** checklist covering first exposure, messages and
manual Success checks. The reviewer can edit them there. `wl release` reads the merged text
and reports unchecked boxes.

```sh
wl config bind flag.checkout command "bin/read-exposure checkout" --change "Set {flag} to {percent}% in the flag dashboard"
wl rollout <slug>
wl rollout <slug> --decision widen --note "<why>"
wl rollout <slug> --applied
```

A flag reader returns a percentage, with an optional percent sign. A client-tool reader
uses the same options as a metric. The change template is printed for the person, who applies
it and sends the drafts. Widening requires the planned entry and exit criteria and guardrails
to be met. `hold` records the person's reason, and `rollback` prepares exposure of 0%. A step
advances when `--applied` reads the prepared exposure back. If the person reads the flag, add
`--exposure <percent>` to give the value. If the read-back differs from the last recorded step,
`wl rollout` reports the difference first. With the person's decision, `--decision adopt --note`
records an approved exposure that is already applied, or `--decision restore --note` prepares
the change back to the recorded exposure.

One reply can give several checks, readings and a decision. Record the checks and readings
first, then the decision in the same turn. The record identifies the reply that supplied an input.
A read of the same exposure, criteria and next step keeps the person's decision. Changes due
to inputs from that reply keep the decision valid. When another value
changes, `wl rollout` names the change and asks for a fresh answer. The event and `wl status
--json` retain a fingerprint of the state used for the decision.

When a merged initiative slice has a Success command reading an unbound flag, `wl rollout`
prints a `wl config bind` command with that reader and a change template. If the person prefers
to report exposure, record their decline with `--decline-binding --note "<why>"`.

Record a delivered draft with `wl rollout <slug> --sent <audience> --note "<where and when>"`.
A binding such as `wl config bind comms.readers repository-skill reader-notes` hands preparation
to that repository skill. Read the indicated skill, write its draft to the printed path and run
the printed `wl prepare` command. The recorded draft carries the skill name and the evidence
label **prepared by repository skill**. Applying a flag change or delivering a message is the
person's step.
`wl status`, `wl next` and the release notes show the recorded rollout. Use the initiative
slug for a rollout shared by its slices, after the slices merge. Learn records the last slice as
done and directs the session to rollout. The initiative's checkpoint is where the person
decides whether to keep, iterate or remove.

## Proposing a branch that you wrote

A branch that was written by hand, or with another tool, can have its pull request without a spec:

```text
$ wl pr start short-links
Branch: short-links, 3 commits over main, at 9b1c7e2.
✓ test  npm test  12.1s
Checks on that commit: PASS.
Not built with wl: no acceptance criteria or approval were recorded.
Description: .wholeloop/work/short-links/pr.md
Next: complete its summary, show it to the person, then run wl pr short-links
```

The checks run on the commit, in a worktree of their own. What you have not committed is neither
checked nor proposed, and `wl` names it. When a check fails, nothing is opened and your branch stays as
it is. `--issue <number>` links the issue, and `--as <slug>` gives the work another name.

`wl pr short-links` pushes the branch and opens a draft with your summary, in the template of the
repository. At its end, one part says which commit was checked, its commits and the review that `wl`
made of it. An update replaces that part and nothing else, so what you wrote around it stays, also in a
pull request that you opened by hand. After a new commit, run `wl pr start short-links` again: without
its checks, `wl` neither publishes nor updates.

`wl pr short-links --ready`, `wl pr short-links --status` and `wl review run short-links` use the same
name. Once it is merged, `wl release short-links` writes its notes and `wl learn start short-links
"<what it was for>"` measures it. `wl clean` never removes a branch that you wrote.

## Publishing a plan

An approved PRD lives in the files of the person who planned it. `wl plan publish <initiative>`
turns it into a milestone and one issue per slice, so the rest of the team can follow the work and
take part of it.

```text
wl plan publish launch-newsletter            # shows everything, and creates nothing
wl plan publish launch-newsletter --create   # creates what the preview showed
```

The preview has the full text of the milestone and of each issue, says where they go, and warns
when the project is public or when a text names a path of your computer. `--create` refuses when
the plan or its destination changed after the preview, and when you have not answered since. Only
you can publish: a policy or a headless turn cannot.

The team sees:

- **A milestone** with the title of the PRD, its goal, the problem, who it is for, its acceptance criteria, its measures,
  the risks and what stays out.
- **An issue for each slice** that can be read on its own: the problem, what it delivers, the criteria it covers, what it
  leaves out, its risk, flag, scope and metrics, and the issues it waits for. A part without content is left out.
- **The `Type`, `Initiative` and `Slice` lines** that [the factory](autonomy.md#take-work-from-a-tracker)
  reads. `wl` adds no label, so the factory takes an issue only after a person labels it.

Notes, research and open questions stay with you. The context of an issue comes from three optional lines under its slice
in the PRD:

```markdown
- [ ] single-spaces (fix): Titles show one space between words.
  Covers: acceptance 1
  Why: Copied titles bring repeated spaces, and the list is hard to scan.
  Leaves out: Capital letters; punctuation.
  Risk: Titles inside code samples must keep their spaces.
```

Without `Why`, the issue shows the problem of the whole plan. To give issues the shape of your team, choose a file with
[`issue-template`](#your-own-templates).

They go to the repository's code host, GitHub or GitLab, with the sign-in of its own CLI. If you
follow slices in another tracker, bind `tasks.track` as [the guide explains](extending.md#publish-slices-to-another-tracker).

Each item is recorded as soon as it exists. If the connection fails, run the same command again and
it goes on with the missing ones. Hidden marks in each issue let `wl` find one that was created and
never recorded, and a milestone is found by its title and text, so nothing is created twice.

After you revise and approve the PRD, publish it again. New slices get an issue and changed ones are
updated. `wl` replaces only the text between its marks, so what the team writes around it stays, as
do ticked criteria. When somebody edited that text or the title, the issue is left alone and named
in the preview, and so is a milestone after any edit. Slices that left the plan are listed with their links for you to close.

`wl plan start <slice> --in <initiative>` starts from the published issue without `--issue`, and the
commit and the pull request say `Closes #<number>`. `wl status <initiative>` lists every link.

## Releasing an initiative in parts

An initiative has one rollout, which starts when every slice is merged. When some parts are useful
before the rest, the PRD can list them as [scopes](philosophy.md#scope). Each scope has its own
flag, metrics and decision, and does not wait for the others.

In this example, the signup form reaches readers, and shows whether they subscribe, before the
weekly digest exists:

```markdown
## Scopes
- [ ] email-signup: Readers can subscribe from any post.
  Measured by: signup-rate, form-errors
- [ ] weekly-digest (after email-signup): Subscribers receive one email a week.
  Measured by: open-rate

## Slices
- [ ] signup-form (feat, in email-signup): Add the form to every post.
  Covers: acceptance 1; instruments signup-rate; adds flag email-signup
- [ ] confirm-address (feat, in email-signup): Confirm the address before the first email.
  Covers: acceptance 2
- [ ] send-digest (feat, in weekly-digest): Send the posts of the week.
  Covers: acceptance 3; instruments open-rate; adds flag weekly-digest
```

Under Rollout, a `### email-signup` and a `### weekly-digest` heading give each scope its flag and
exposure steps. Launch can use the same headings. A scope without a flag or without metrics says
`N/A — <reason>` in that place. An initiative has two to four scopes, with one to seven slices
each, and most need none.

Every metric belongs to a scope. A guardrail can belong to several, and is read for each one in its
own window. Scopes are independent unless one names another with `after`. Here, `send-digest` starts
when `signup-form` and `confirm-address` are merged. `wl plan check` lists every mistake in the
split before you approve it.

After the approval, use the slug of the scope:

```sh
wl rollout email-signup
wl learn email-signup
wl log email-signup
wl drop weekly-digest "<why>"
```

The rollout of a scope starts when its slices are merged or dropped. Its checkpoints count from its
own full exposure, or from its last merge when it has no flag, and read only its metrics. `wl status`
shows one line for each scope under the initiative, and `wl next` offers the work of all of them. The
initiative is done when every scope has a decision or was dropped.

Dropping a scope leaves out the slices that have not started. `wl drop` refuses it while one of its
slices is in progress, or while another scope comes after it.

A revision can add a scope, move a slice that has not started, or split an initiative that had no
scopes, until its rollout starts. A slice in progress goes on as it was. Once the rollout of a scope
has started, that scope keeps its flag and its metrics.


## Learning at checkpoints

Put `Checkpoints: D+7, D+30` in the approved Measurement plan, above or below the table.
Set a repository default with `wl config set checkpoints "D+7, D+30"`. An explicit
`Checkpoints: none` uses the ordinary learn flow. Dates start at the verified step that
reached full exposure, or the merge without a rollout. Each window ends at its checkpoint
and starts at the preceding checkpoint or at release for the first one.

`wl next` and `wl status` show the next due date. `wl learn <slug>` reads the due window
through the pinned bindings. A metric command can use `WHOLELOOP_CHECKPOINT_FROM`,
`WHOLELOOP_CHECKPOINT_TO`, `WHOLELOOP_METRIC_WINDOW` and `WHOLELOOP_METRIC_CLOSING_RULE`.
Tool arguments can use `{window-start}`, `{window-end}`, `{window}` and `{closing-rule}`
in JSON strings. The impact table carries the baseline, value, change, target and evidence.
An observed zero stays a number. Missing observations show their state, and failed
guardrails appear first.

Reading the same table again keeps an answer the person has already given. A changed value or
result calls for a fresh decision. Status records a fingerprint of the evidence used.

After seeing the impact, the person can choose `continue` to wait for the next checkpoint,
or `keep`, `iterate` or `remove`. A keep after a flagged release prepares `remove-flag.md`
beside the approved plan. A `tasks.track` command receives the proposal path in
`WHOLELOOP_TASK_FILE` and a stable `WHOLELOOP_TASK_KEY` to use when creating or finding the
task. A tool binding can put `{task-key}`, `{task-file}` and `{task-body}` in its JSON
arguments and select the task identifier with `--value`. Make the call `wl learn` requests,
then repeat it to verify the recorded result. Use the same key across retries. A repository
skill binding can guide the person through taking the proposal to their tracker.

`wl plan start --after <slug>` carries the decision, its reason and the latest impact table
into the next planning turn. With chaining on, iterate and remove lead to that plan in the
same turn, up to its approval. The release notes and `wl status --json` carry the recorded
checkpoint history.


## Review

For a teammate's pull request or a branch, invoke the review skill with its number, URL or branch
name. `wl review start <target>` pins the head, writes `change.diff`, `description.md` and
`commits.txt` in the printed work folder, and lists the repository's review rules. Without an
approved spec, the pull request description and readable linked tracker items supply its intent.
A repeat review compares from the last finished review's head and includes earlier findings and
new comments. Record each finding with `wl review finding <id> --file <path> --line <n> --note
"<finding>"`. `wl review finish <id>` finishes the local report. The person may publish it with
`wl review finish <id> --post` from their terminal.

### Review from several angles

One reviewer with many questions gives most of its attention to the first problem it sees. `wl review run`
asks each question to a reviewer of its own, all at the same time:

```text
$ wl review run sort-by-date
Reviewing sort-by-date from 4 angles, with up to 8 turns, or 16 if they have to be repeated.
  correctness  codex
  security     claude example-large
  guidelines   codex
  tests        codex
  second look  codex
Usually: 2 to 4 minutes and 20k to 45k output tokens (9 reviews with these angles)

  correctness  10
  security     10
  guidelines    8  1 important
  tests         5  1 serious
1. serious, tests: test/sort.test.js:14
   The test compares the list with itself, so it cannot fail.
2. important, guidelines: src/sort.js:3
   Dates are parsed by hand, and CONTRIBUTING.md asks for parseDate.
Not counted: 2 minor, 1 refuted. wl review show sort-by-date lists them.
```

It takes a slug, a branch, or the number or URL of a pull request. A build can be reviewed before its commit,
once its files passed the checks.

| Angle | What it asks |
| --- | --- |
| `correctness` | Does it do what the spec says, also for inputs that no test tries, and nothing else? |
| `security` | Can data from outside reach something without being checked? Does it show or keep something it should not? |
| `guidelines` | Does it follow the written rules of the repository, and the way it already solves the same problem? |
| `tests` | Would each new or changed test fail if the behaviour were wrong? |
| `performance` | Does it repeat work for each item, or do in a loop what could be done once? |
| `simplicity` | Does it write again something that exists, or leave code that nobody uses? |

A team can add [questions of its own](extending.md#write-an-angle-of-your-own), such as whether a screen uses the
design system. `wl review angles` lists all of them, with who wrote each one and what would answer it.

The first four are the default. `review-angles` chooses others, and `--angles security,tests` does it for one
review. `review-parallel` says how many work at the same time.

- **Each reviewer reads and records, and nothing else.** It gets the spec or the description, the change, the
  rules for those files and its question, in a checkout of its own. It cannot edit, run checks, commit or
  publish. If a file of that checkout changes, the review does not count.
- **Every finding has a place and a level.** `serious` is a wrong result, a broken contract, a security problem
  or lost data. `important` should be corrected before the merge. `minor` is the rest. A line that the change
  does not touch counts only when the reviewer says how the change makes it a problem.
- **A second reviewer tries to refute** what is serious or important. A finding falls only with a reason, and
  stays when nobody can tell.
- **`wl` counts, not the model.** An angle starts at 10 and loses 5 for each serious finding and 2 for each
  important one. The scores are not added up, so a good one cannot hide a bad one.
- **An angle without an answer** is asked once more. After that it shows `no answer`, the review is incomplete
  and the command ends with 1. Run it again to ask only for what is missing, also after an interruption.

Each angle can have its own client and model, and so can the second look:

```sh
wl config set review.security.client claude --user
wl config set review.security.model example-large --user
wl config set review-refute-model example/other --user
```

`--client` and `--model` cover the whole review. Then come the settings of the angle, `review-client` and
`review-model`, and `run-client` and `run-model`, those of the repository before yours. Each client sends the
change to its own provider and spends from that account, so the list appears before anything starts. A client
that is not installed stops the review there.

`wl review show <target>` lists everything that was found, also what does not count and why. `wl cost --by angle`
shows how many findings of each angle and model were confirmed or refuted, and what they cost. It cannot know what
nobody found. Nothing is published: `wl review finish <id> --post` is still yours to run from your terminal.
An [unattended run](autonomy.md#review-the-build-from-several-angles) can use the same review.

More angles cost more. In a measurement with eight small builds and one model, a single reviewer and four angles found
the same six seeded defects, and the angles used almost four times the output tokens. `/wl-review`, or `run-review on`
in an unattended run, is enough for many small changes. Your own numbers are in `wl cost --by angle`.

### Hold a build back until its review is good enough

A review is advice unless you set a minimum. With one, `wl build commit` refuses a build until every angle reaches it,
on exactly the files that passed the checks:

```sh
wl config set review-minimum 10 --user
```

```text
build → checks and criteria → review → every angle at the minimum? → approval → commit → pull request
  ↑            failed │                          no │
  └───────────────────┴──────────── findings ───────┘
```

`wl build finish` asks for the review once the checks pass, and `wl review run <slug>` does one round:

```text
Review of sort-by-date, round 2 of 3 (minimum 10, set by you)
               round 1   round 2
  correctness        10        10
  security           10        10   not touched
  guidelines          8        10
  tests               5        10
Passed on the files that passed the checks.
```

- **Each finding is corrected or answered.** The build changes the code, or says why it is right with
  `wl build answer <slug> <number> "<reason>"`. The second reviewer judges the answer, and never the build that wrote it.
  When the approved spec is what stops the correction, `--spec "<what it has to decide>"` says so, and the spec can change first.
- **Every check runs again** after a correction, because it can break something else.
- **The first round reads everything.** Each reviewer is told that nobody reads the whole change again, and the build gets
  all of it at once. Small findings come without a number, to be corrected with the rest.
- **The next round looks at the correction.** An angle that found something reads its findings, the answers and what
  changed. It counts what the correction brought, and anything serious. Something important in a part that it had already
  read is recorded as found late and holds nothing back, unless it says how the correction causes it.
- **A content angle waits.** One that reached its minimum with nothing to correct is not asked while another has something
  open. Then it reads everything that changed since its own last reading, before the build passes.
- **What comes later counts too.** A follow-up of the pull request needs its own review. Bringing the base in needs
  one only when it touches the files of the change.

A 10 means that nobody confirmed a serious or important finding. It does not mean that there is nothing to find. Minor
remarks are listed and hold nothing back, because there is always another one.

The review takes nobody's place. After it passes, your [approvals](#settings) decide what follows: with `spec-and-result`
you see the change with its scores and approve it, and with `spec` or `none` the build goes on to its commit and pull
request. [Unattended runs](autonomy.md#hold-an-unattended-build-back) go round by themselves.

The rounds end without a commit after `review-rounds`, or after one that closed no finding, since another would repeat
it. The work stays where it is, and you choose:

| Choice | Command |
| --- | --- |
| Give it more rounds | `wl build start <slug> --review-rounds <n>` |
| Accept what is open | `wl review accept <slug> --note "<why>"` |
| Drop the work | `wl drop <slug> "<why>"` |

Only you can accept. The pull request then shows what was open and your reason, and a later change needs its own review.
It always shows the last scores, who reviewed, the rounds, what was refuted, and what is left: the small findings and the
ones that came late, also about the plan. The late ones are for you to weigh, because no second reviewer checked them.

An angle can have a minimum of its own, with `review.<angle>.minimum` or `minimum` in its file. When the repository and you
both set one, the higher counts. A build keeps the minimum and the angles that it started with, so lowering them does not let
work in progress through. `wl config set review-minimum none --user` turns it off for the next ones.

### Answers on the pull request

For a wholeloop draft, `wl pr <slug> --status` records the code host's checks and comments since
the last build, tied to the published head. `wl run <slug>` can start a follow-up on the same
branch for a failed check or requested change. Only the required checks count, or all of them when
the repository requires none; the check output and placed comments
are the brief. The original build and its follow-ups share the policy attempt limit. Follow-up
commits list the review comment identifiers. A question, a comment without a file and line or
a changed remote head stops for the person. Posting replies, resolving comments, requesting
another review and merging are the person's decisions.

The person can ask for an independent review of a build with `/wl-review <slug>` in a new
session, before its commit or after it, as under the `spec` approvals level. The reviewer knows
only the spec, the change `wl build finish` wrote next to it and the repository, and reports
located problems the checks cannot see: requirements not really met, changes nobody asked for,
logic copied instead of reused, avoidable cost, and tests that would not catch a regression.

The review is optional (#65). Measured on builds with seeded defects, it found all three, with no
false findings, at about a third to a half of a build's tokens.

After the commit, running `/wl-build <slug>` again reopens the build for a follow-up on its
branch, through the same checks and criteria, and `wl pr` pushes it to the open pull request.

When a pull request conflicts with its base, for example after a sibling slice of the same
initiative merged first, `wl next` says so and prints `wl build start <slug> --update`. It merges origin's base branch into the build and leaves the merge uncommitted,
listing any conflicting files for the agent to resolve with its editing tool. `wl check --for`
refuses while a conflict marker remains, and `wl build commit` concludes the merge after a
passing check, with the base as its second parent, so `wl pr` pushes it without a force-push.
A follow-up made only to bring the base in does not count against the spec in `wl lessons`.


## Names

Work is named the way a team would name it. The branch is `<type>/<issue>-<slug>` when the work
has an issue (`wl plan start finance-tracker-cli --issue 42 "<idea>"`), and `<type>/<slug>`
otherwise. The commit subject and the pull request title are the same Conventional Commit line,
and an issue is linked with `Refs #42` in the commit and `Closes #42` in the pull request. The issue
of a [published slice](#publishing-a-plan) is linked with `Closes #42` in both.

A build only ever creates its branch. If a branch with that name already exists, locally or on
`origin`, for example from an earlier run of the same work, `wl build start` refuses and says what
to do; it never adopts, renames or deletes it.

To use another branch pattern, set it, with `--shared` when the team uses it too:

```sh
wl config set branch "{type}/{issue}-{slug}"
```


## Checks

`wl` proves a change with the commands your project already uses, whatever its language and tools. Any
command is a check: it proves a change when it ends with 0. `wl setup` asks which ones they are, and what
has to run before them in a new copy of the project, when it does not find them on its own:

- **A task runner goes first** (Make, just, Task), because it has what the developers of the project use. A
  target that runs everything, `check`, `ci`, `verify` or `validate`, runs alone. Otherwise `typecheck`, `lint` and
  `test`, and the languages add only what it does not name.
- **The scripts of `package.json`** follow the same rule and run with the package manager of the lockfile (npm,
  pnpm, yarn or bun). npm's placeholder test script is ignored.
- **The usual tools of a language**, when a file of the project says that it uses them: Python, Go, Rust, Java and
  Kotlin with Gradle or Maven, .NET, Ruby, PHP, Elixir, Swift, and C or C++ with CMake.
- **The packages of a workspace**, when its root has no check of its own.

Each of these is a [convention](extending.md#write-a-convention): one file with data that you can replace, or add
for a tool that is not here. `wl check --list` says which file and which convention each check comes from. It reads
the files of the project and runs nothing. In any other project, `wl setup` asks.

To choose the checks yourself, declare them, which overrides detection. They are yours
for this repository. Add `--shared` to write them to `.wholeloop/config.json` for your team:

```sh
wl config add-check test "./run-tests"
wl config add-check api "cd services/api && ./run-tests"
wl config set setup "./install-tools"          # what a new copy needs first
wl check --list
```

Your own checks are not part of the repository, so the pull request lists the ones that ran. If
they change after a build starts, its report and the pull request name what changed.

Commit a shared file, or leave it as the only change: `wl build start` then commits it on its own,
before the build, so it never mixes with the change being reviewed. The commit names what
changed, such as `chore(wholeloop): update the site setting`. When slices start from the same
uncommitted change, each branch carries that commit: `wl build start` and the pull request name
the other branch, and whichever merges second takes it in with nothing to resolve.
`wl check --list --for <slug>`
lists a build's checks and its criterion commands without running them or spending an attempt.
Inside a build worktree, `wl config` reads and writes that checkout's shared config. The build commits
those edits with its other changes. `wl check` warns when checks from the main checkout are
missing. Run `wl config copy-checks` from the worktree or `wl config copy-checks --for <slug>`
from the main checkout to bring in the missing names and keep the worktree's own commands.

Ctrl-C ends the check that is running, with every process it started, and removes what `wl` prepared
to try a test without the change. The same happens with any other command that `wl` runs, and when the
terminal is closed. An interrupted check spends no attempt. If a check takes too long to leave, press
Ctrl-C again to end it at once.

A check whose command does not exist, or has no permission to run, is told apart from one that fails:

```text
? lint   could not run: linter was not found
✓ test   3.1s
FAIL (1 of 2 checks could not run)
```

The gate still fails, because nothing passes without having run. A build spends no attempt on it: it
stops and says what to install. A tool that a check starts by itself, and whose absence the check
reports with an exit code of its own, is an ordinary failure.

A dependency needs only the manifest edit. The next `wl build start` or `wl check` for that
worktree reruns setup when its dependency files change, before a check attempt. Detected setup
refreshes the lockfile after a manifest-only dependency edit. Commit the resulting lockfile with
the manifest.


## Settings

Every preference has a default, and a repository changes only what it needs, with `wl config set`.
`wl config show` starts with what was changed and which file sets it, and `--all` lists every setting.
[`wl setup`](getting-started.md#get-a-repository-ready) proposes the few that a repository usually needs.

| Setting | Default | What it decides |
| --- | --- | --- |
| `approvals` | `spec-and-result` | How often the loop stops for the person |
| `branch` | `{type}/{issue}-{slug}` | The branch name for each build |
| `verify` | `standard` | How far the agent checks the person's criteria before handing over: `criteria` (not at all), `standard` (builds or runs the project, no browser) or `thorough` (also a browser for visual changes) |
| `limit` | `3` | Attempts per build, unless `wl build start --limit` says otherwise |
| `research-sources` | unset | The sources a [research](#choose-where-a-research-looks) uses, such as `repository,decisions`. Unset uses all of them |
| `research-budget` | `30000` | The output tokens a researched brief may spend, such as `30000` or `30k`. `wl discover check` measures it from the client's records; `wl doctor <client>` says whether they can be read |
| `research-angles` | `off` | Whether a research asks [each source with its own reader](#ask-each-source-with-its-own-reader). It can also be a personal setting, with `--user` |
| `research-parallel` | `6` | How many readers work at the same time, from 1 to 6. It can also be a personal setting, with `--user` |
| `research-required` | unset | The sources [that a brief needs](#ask-each-source-with-its-own-reader), such as `usage,decisions`. A personal list adds to the shared one, with `--user` |
| `research-client`, `research-model` | Unset | The client and the model of the readers. Unset uses the client of the session. They can also be personal settings, with `--user` |
| `research.<angle>.client`, `research.<angle>.model` | Unset | The client and the model of one angle, such as `research.numbers.model`. They can also be personal settings, with `--user` |
| `goal-readings` | `3` | How many times a [goal](#working-towards-a-goal) that is read on each commit reads its number there. The middle one counts |
| `goal-patience` | `2` | How many [attempts in a row](#attempts) without a gain end a goal |
| `goal-files` | `none` | Paths or patterns, separated by commas, of files that decide [how a goal is measured](#attempts) and that its commands do not run by name. An attempt that changes one stops for the person |
| `guides` | unset | [The guide that each model reads](#choose-the-guide-that-each-model-reads), as patterns such as `local/*=short-own,*=payments`. The ones of the repository are tried before yours |
| `run-review` | `off` | Whether another model [reviews a headless build](autonomy.md#review-the-build-with-another-model) before its pull request: `on` is one reviewer, and `angles` one for each question. It can also be a personal setting, with `--user` |
| `review-angles` | `correctness,security,guidelines,tests` | The questions of a [review from several angles](#review-from-several-angles), 8 at most, built-in or [your own](extending.md#write-an-angle-of-your-own). A shared list is the least that is asked, and a personal one adds to it. It can also be a personal setting, with `--user` |
| `review-parallel` | `4` | How many angles work at the same time, from 1 to 8. It can also be a personal setting, with `--user` |
| `review.<angle>.client`, `review.<angle>.model` | Unset | The client and the model of one angle, such as `review.security.model`. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `build-easy-client`, `build-easy-model`, `build-hard-client`, `build-hard-model` | Unset | The client and the model that [build an easy task and a hard one](autonomy.md#choose-the-model-by-how-difficult-the-task-is). Unset uses `build-client` and `build-model`. They can also be personal settings, with `--user` |
| `escalate` | `on` | Whether a build with nobody there that fails twice [goes on with the model of the next level](autonomy.md#choose-the-model-by-how-difficult-the-task-is). It can also be a personal setting, with `--user` |
| `review-minimum` | `none` | The score, from 1 to 10, that every angle has to reach [before a build is committed](#hold-a-build-back-until-its-review-is-good-enough). It can also be a personal setting, with `--user`, and the higher one counts |
| `reserve-client`, `reserve-model` | Unset | The client and the model that write [reserved checks](#checks-that-the-builder-does-not-see). Once one of the two is set, headless runs get them too. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `reserved-limit` | `3` | How many reserved checks a model writes for a change at most, from 1 to 10. It can also be a personal setting, with `--user` |
| `reserved-for` | `easy,normal,hard` | The difficulties of a task that get reserved checks from a model. It can also be a personal setting, with `--user` |
| `reserved-rounds` | `2` | How many times a [reserved check](#checks-that-the-builder-does-not-see) sends a change back before the build stops for you. It can also be a personal setting, with `--user` |
| `review-rounds` | `3` | How many times a build with a minimum is reviewed before it stops for you. It can also be a personal setting, with `--user` |
| `plan-angles` | `criteria,scope,facts` | The questions of the [review of a spec](#review-a-spec-before-you-approve-it), built-in or your own. A shared list is the least that is asked, and a personal one adds to it. It can also be a personal setting, with `--user` |
| `plan-minimum` | `none` | The score, from 1 to 10, that every angle has to reach [before the spec of a change is approved](#review-a-spec-before-you-approve-it). It can also be a personal setting, with `--user`, and the higher one counts |
| `plan-rounds` | `2` | How many times a spec with a minimum is reviewed before it stops for you. It can also be a personal setting, with `--user` |
| `plan.<angle>.client`, `plan.<angle>.model`, `plan.<angle>.minimum` | Unset | What one angle of a spec uses and needs, such as `plan.facts.model`. The first two default to `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `review-refute-client`, `review-refute-model` | Unset | The client and the model of the second look at the findings. They can also be personal settings, with `--user` |
| `decision-against` | `off` | Whether another reader writes [the case against a decision](#hear-the-other-side-before-deciding) before you take it, on a framed problem or a released change. It can also be a personal setting, with `--user` |
| `against-client`, `against-model` | Unset | The client and the model of that case. Unset uses `review-client` and `review-model`. They can also be personal settings, with `--user` |
| `verify-research` | `off` | Whether `wl discover finish` asks for a [check of the brief](#check-a-brief-with-another-model) by `review-client` and `review-model`. It can also be a personal setting, with `--user` |
| `plan-budget` | `10000` | The output tokens a plan may spend, questions included, such as `10000` or `10k`. `wl plan check` measures it as `wl discover check` measures research; `wl plan approve` prints what was spent |
| `prd-budget` | `25000` | The output tokens an initiative may spend on its PRD, measured by `wl plan check` |
| `worktrees` | `on` | Whether a new build runs in its own worktree, leaving your checkout untouched. `off` builds on your checkout, switching it to the build's branch, and keeps the working files in the repository |
| `workspace` | `user` | Where [working files and build worktrees](#where-everything-lives) go: `user` is your own folder, `repository` is `.wholeloop/` in the repository. It can also be a personal setting, with `--user` |
| `proof-folder` | `none` | The folder where `wl run` and `wl factory` leave [the proof of each change](#sending-the-proof-of-a-change) that a policy finished: an absolute path outside the project, or one that starts with `~/`. It can also be a personal setting, with `--user` |
| `spec-template`, `prd-template` | `built-in` | The Markdown file whose [sections a spec or a PRD follows](#your-own-templates). They can also be personal settings, with `--user` |
| `queue-order` | `source` | [What decides which queued task goes first](autonomy.md#choose-which-task-goes-first): `source`, or some of `priority`, `position` and `oldest`. It can also be a personal setting, with `--user` |
| `queue-priorities` | `urgent,high,normal,low` | The names of the priorities in your tracker, the highest first. It can also be a personal setting, with `--user` |
| `queue-incomplete` | `ask` | What happens with a [queued task without acceptance criteria](autonomy.md#tasks-without-acceptance-criteria): `skip`, `ask` or `propose`. It can also be a personal setting, with `--user` |
| `queue-states` | `none` | What your board calls [each state of a task](autonomy.md#show-the-work-on-your-board), as in `taken=In progress,review=In review`. It can also be a personal setting, with `--user` |
| `queue-assigned` | `skip` | Whether the factory leaves a queued task that has somebody assigned: `skip` or `take`. It can also be a personal setting, with `--user` |
| `queue-authors` | `writers` | Whose tasks the factory starts with nobody there: `writers`, which are the accounts that can write to the repository, names of accounts separated by commas, or `anyone`. What the repository says with `--shared` always counts, and a personal value can only make it stricter |
| `queue-signals` | `after` | When the factory starts [the corrections of signals](autonomy.md#let-the-factory-correct-what-fails): `after` the queue, `before` it, or before it only what is `urgent`. It can also be a personal setting, with `--user` |
| `queue-goals` | `after` | When the factory starts [the attempts at a goal](autonomy.md#let-the-factory-work-towards-a-goal): `after` the queue or `before` it. It can also be a personal setting, with `--user` |
| `factory-interval` | `5` | The minutes between two looks of [`wl factory --watch`](autonomy.md#keep-the-factory-watching) at the queue. It can also be a personal setting, with `--user` |
| `factory-parallel` | `1` | How many tasks the factory works on at the same time, never more than the runs of the policy. It can also be a personal setting, with `--user` |
| `factory-restarts` | `5` | How many times in a row [the factory service](autonomy.md#start-the-watch-again-by-itself) starts again after an error, before it gives up and tells you. It can also be a personal setting, with `--user` |
| `factory-pause-after` | `3` | How many tasks in a row can stop for the same cause before [the factory takes nothing new](autonomy.md#when-the-problem-is-not-the-task) and asks you, or `off`. It can also be a personal setting, with `--user` |
| `factory-fallback` | None | The clients that a new task uses [while yours cannot work](autonomy.md#when-the-problem-is-not-the-task), in order, as in `codex,opencode:provider/model`. It can also be a personal setting, with `--user` |
| `merge-method` | `detect` | How [a policy merges](autonomy.md#merge-with-nobody-there): `detect`, which uses the usual way of the code host, `squash`, `merge` or `rebase`. It can also be a personal setting, with `--user` |
| `merge-wait` | `60` | The minutes that the pipeline of the default branch can take after a merge of the policy, before you are told. It can also be a personal setting, with `--user` |
| `merge-watch` | `60` | The minutes that `wl` goes on looking at the checks of a merge of the policy [after they passed](autonomy.md#merge-with-nobody-there), because a host can list another one later. `0` looks only once. It can also be a personal setting, with `--user` |
| `expose-wait` | `24` | The hours that each step of a rollout lasts at least when [a policy takes them](autonomy.md#release-and-widen-with-nobody-there). A grant keeps the value that you saw |
| `expose-interval` | `15` | The minutes between two readings of a rollout that a policy follows. It can also be a personal setting, with `--user` |
| `policy-rehearsal` | `offer` | Whether a grant that goes further than a draft first needs [a good trial of it](autonomy.md#try-a-grant-before-giving-it): `offer` or `require`. Every layer counts, so nobody can take away what the repository asks for |
| `policy-person` | `none` | The decisions that stay with a person [whatever a policy says](autonomy.md#merge-with-nobody-there), separated by commas: `merge`, `release`, `expose`, `learn`. Every layer counts, so nobody can take away what the repository asks for |
| `signals-action` | `list` | What happens with [a signal that deserves a task](autonomy.md#turn-what-goes-wrong-into-tasks): `list`, `propose` or `create`. It can also be a personal setting, with `--user` |
| `signals-details` | `off` | Whether the task of a signal has its details, which can hold private data. It can also be a personal setting, with `--user` |
| `signals-interval` | `15` | The minutes between two readings of a source of signals by the factory. It can also be a personal setting, with `--user` |
| `signals.<name>.when`, `signals.<name>.ignore` | None | [The rules of a source](autonomy.md#turn-what-goes-wrong-into-tasks), which say what deserves a task. `none` removes one. They can also be personal settings, with `--user` |
| `signals.<name>.urgent` | None | The rule that chooses what goes before the queue, with `queue-signals urgent`. It can also be a personal setting, with `--user` |
| `signals.<name>.per-day` | `3` | How many tasks `wl` makes for that source in a day. It can also be a personal setting, with `--user` |
| `signal-template` | `built-in` | The Markdown file whose [sections the task of a signal follows](#your-own-templates). It can also be a personal setting, with `--user` |
| `issue-template` | `built-in` | The Markdown file whose [sections a published issue follows](#publishing-a-plan). It can also be a personal setting, with `--user` |
| `pr-template` | `detect` | The Markdown file that a pull request description follows. `detect` uses the one the code host reads, or the built-in shape without one. It can also be a personal setting, with `--user` |
| `attribution` | `drop` | Whether a commit names the co-authors that the reason of a build adds. Some clients sign the work of their model: `drop` leaves those lines out and says so, and `keep` writes the co-authors as trailers at the end of the commit. It can also be a personal setting, with `--user` |
| `terminal` | `rich` | How `wl` looks in your own terminal: `rich` has colour, lines that fit in it and the progress of a slow command, and `plain` is the text that a pipe or a client gets. It is a personal setting for every repository, and works outside one |
| `agent-programs` | `none` | The names of other programs whose commands [are never your decision](autonomy.md#what-counts-as-your-decision), separated by commas, besides the clients that `wl` knows. It is a personal setting for every repository, and only you can take a name off it |
| `setup` | `detect` | The command that installs what the checks need in a new worktree. `detect` uses the lockfile's, `none` runs nothing |
| `format` | `detect` | The command `wl check --for` runs before the checks, so a commit hook has nothing left to reformat: `detect` uses the package `format` script, `none` runs nothing. It lists the files it changed; `wl doctor --all` shows it |
| `worktree-links` | `none` | Ignored files to link, never copy, into a new worktree, such as `.env`, separated by spaces. Only paths git ignores are linked |
| `turn-env` | `none` | The names of the variables that [a turn without you and its checks](autonomy.md#choose-what-a-turn-receives-from-your-environment) also receive, separated by commas, as in `DATABASE_URL,STORYBOOK_*`. It can also be a personal setting, with `--user` |
| `test-paths` | The usual names: a folder such as `test`, `tests`, `spec` or `__tests__`, or a name such as `*.test.*`, `*_test.*`, `test_*.*` or `*Test.*` | Comma-separated repository-relative test file glob patterns for sensitivity trials, or `none` when the project has no files for its tests |
| `check-files` | `none` | Files that [decide whether a change passes](#when-a-change-alters-its-own-checks) and that no command of a check names, as comma-separated paths or patterns, such as `ci/**,rules/**` |
| `rewritten-files` | `none` | Files that a check [writes differently each time](#what-passed-is-what-is-committed), as comma-separated paths or patterns, such as `reports/**`. A change in them does not run the checks again |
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


## Commit hooks

Every commit `wl` makes goes through the repository's `pre-commit` and `commit-msg` hooks, found
where git looks for them, including `core.hooksPath` as husky sets it. If a hook fails, nothing is
committed and `wl` shows its output. If `pre-commit` changes a file, for example by formatting it,
nothing is committed either: the change is kept, and the checks run again with `wl check`, so the
commit still holds exactly what passed. A `commit-msg` hook may rewrite the message.


## JSON contracts

Commands with `--json` print one object, identified by its `schema` field, such as
`wholeloop/status@2` or `wholeloop/error@1`. The package ships the matching JSON Schemas
under [`schemas/`](../schemas/), one file per versioned name. A schema describes every field
that version can emit, including which ones may be absent.

Adding an optional field keeps the version. Removing or renaming a field, or changing its
type or meaning, requires the next version. A command may offer both versions for one
release when a consumer needs time to switch. Readers can ignore optional fields introduced
after the schema copy they use.

New events use `wholeloop/event@2`, which adds the `kept` sensitivity result. Existing
`wholeloop/event@1` lines remain readable against their original schema. If a line fails validation, it is skipped during
projection. `wl status` and `wl doctor` report the run and line, also under `invalidEvents`
in JSON. An incomplete final line from an interrupted append is tolerated.

Run `npm run schemas` after changing a contract. The gate checks the published files against
their declarations and compares them with committed versions.
