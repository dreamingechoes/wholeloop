# wholeloop

[![Check](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml/badge.svg)](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml)

wholeloop helps you take an idea to a reviewed pull request with a coding agent, through one short
loop: agree a spec, let the agent implement it on its own branch, prove it with your project's own
checks, and open a pull request. The `wl` command does the deterministic work (running checks,
recording results, committing exactly what passed), so the agent needs few tool calls and its
"done" is always backed by evidence.

Adapters are available for Claude Code, Codex and OpenCode.
[adapters/README.md](adapters/README.md) describes what a client adapter
provides and how to add one.

## Status

Early development; not published yet. Plans, decisions and progress live in the
[issues](https://github.com/dreamingechoes/wholeloop/issues) and the milestone board. Every pull request runs the gate on Linux and macOS and checks the packed package in isolation.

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
   spoke; outside any client session, in your own terminal, it is recorded as yours. A second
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
   Once the spec exists, `wl plan check` also prints what you approve: its path, its Goal, its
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

   An idea larger than one change becomes an initiative. `wl plan start <slug> --type initiative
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
2. `/wl-build <slug>`: `wl` first checks that the base passes, so an existing failure never costs
   an attempt, and refuses a base that is behind origin, so the change never builds on code that
   is already out of date. Without a network it says so and builds on the local base. The agent then implements the spec on its own branch and runs `wl check` until the
   project's checks pass, up to a limit. The build runs in its own worktree,
   `.wholeloop/worktrees/<slug>/`, which git ignores: your checkout keeps its branch and any
   uncommitted changes, and `wl` commands work from either place. A new worktree holds only what
   git tracks, so `wl` first links the ignored files listed in `worktree-links`, such as `.env`,
   and runs the setup command: the one in `setup`, or the one the lockfile implies (`npm ci` for
   `package-lock.json`, and likewise for pnpm, yarn, Bundler and Mix). A failed setup cleans up
   the worktree and branch it created. Repeat `wl build start` after an interruption. If there are
   changes or new commits, review them before discarding them with `wl clean <slug> --discard`.
   A tool in your checkout that
   reads every file without honouring `.gitignore`, such as Prettier 2 run on `.`, can see a
   worktree's files while a build runs, and a formatter would rewrite them. List `.wholeloop/` in
   that tool's own ignore file, such as `.prettierignore`; `wl config set worktrees off` builds on
   your checkout as before. When a check the agent wrote fails because of the check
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
   person can still choose its command; `Follow it now.` only applies to this session's work. An
   initiative whose slices are all merged or dropped shows as `done` in `wl status`.

   `wl status` shows the latest run of each slug and says how many earlier runs it left out.
   `wl status --all` lists the full history across repositories. `--json` keeps the full history
   in its scope and marks earlier runs with `replaced: true`. `wl status` names leftover
   worktrees under `.wholeloop/worktrees/` and offers `wl clean` for the ones a merged or
   dropped run owns. Review a leftover without a recorded owner before removing it.

   `wl cost <slug>` shows what each step of a run cost: plan, each approved revision, build,
   each follow-up, release, learn and drop, with the time, the person's messages,
   the tool calls and the tokens, read from the client's own session files. Each event `wl`
   records names the client session it ran in; for runs recorded before that, the session is
   found by repository and time, and the report says so. A step whose session cannot be read
   shows its time from the record and the rest as unknown, with the reason. The `Steps` row adds
   up the steps. When subagents contribute, a line shows their thread count and share of the
   totals, and JSON includes the breakdown per step and in the total. Another line counts
   the turns that fall between steps in no row, such as cleaning
   up branches after a release. Shared turns split at recorded events, and intervening turns
   that belong to another run stay with that run. Time is the client's working time without
   pauses between turns, and a shared turn is marked. JSON adds `activeSeconds` alongside the
   original times. Dropped runs report their cost and the reason.
   `wl cost` without a slug totals the runs in the current repository, including drops. Money is
   left out: prices change and depend on the plan.

`wl <command> --help` shows how each command is used.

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
source, and records what it spent. A brief informs a decision and takes none: you decide whether
a frame, a plan or nothing follows. With `chain` on, once you choose, the agent goes on with that
step in the same turn. `wl frame start <slug> --from <brief> "<problem>"` prints the
brief's question, answer, findings with their sources, and unknowns, as candidate evidence;
`wl plan start <slug> --from <brief> "<idea>"`, for a change or with `--type initiative`, prints
them as context, and an initiative's PRD starts its Problem from the answer. When nothing follows,
`wl drop <slug> "<why>"` closes the brief. `wl status` shows a question as `researching` or
`briefed` with what it spent and `framed as` or `planned as` what started from it, `wl next`
points to research in progress and to a finished brief until something starts from it, and
`wl cost` reports research as a step of its own. `/wl-discover` follows `skills/wl-discover/references/research-guide.md`.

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
a step of its own. `/wl-frame` follows `skills/wl-frame/references/framing-guide.md`.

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

## Specs

The [initiative guide](skills/wl-plan/references/initiative-guide.md) shows the formats for the
measurement table, rollout steps and launch audience. These sections also work in a single change
spec. A measurement row names an adoption or guardrail metric, baseline with provenance, target,
source, window and closing rule. An uninstrumented metric must name its instrumentation slice in
the PRD. Use `N/A — <reason>` for PRD sections that do not apply.

For visible work, the spec starts from the receiving page's composition. Its visual criterion
compares the result with that page at the widths and themes it supports.

A spec has three to seven acceptance criteria, each one observable and ending with how it is
checked:

```markdown
- [ ] `'a  b'` becomes `'a b'` — checked by test "collapses repeated spaces"
- [ ] Data stays out of git — checked by command "git check-ignore data/transactions.json"
- [ ] The date and the reading time fit on one line — checked by the person at 375px width
```

Several checks are joined with "and", as in `checked by command "a" and command "b"`; repeating
"checked by" after "and" reads the same. `wl plan approve` refuses a criterion without one of
these forms, two criteria on one line, a check left in a line's text where it would never run,
and a spec that only the person can check. A Success command on another origin than the `site`
setting is listed as not rehearsed, with both named, so a misspelt domain shows before approval.
During the build, `wl check --for` verifies each criterion after the checks: the named test must have passed in their output, and `wl` runs each command
itself. An attempt with a failed criterion is a failed attempt, and the pull request ticks what
`wl` verified, with its evidence, leaving the rest to the reviewer. A check that rewrites files,
such as a build that writes generated output, is named with what it changed, and the tree it
leaves counts as checked, so it never costs another attempt. A file it rewrites that is in
`.gitignore` but still tracked is pointed out, since removing it from the index stops this.

If the spec needs correcting before the build's first commit, the person approves the change
and `wl plan approve <slug>` records it without stopping the build or resetting its attempts.
Run `wl check --for <slug>` again to check the new criteria before committing.

Before the person approves, `wl build finish` also lists what is worth a closer look because it
goes beyond the spec: deleted files, changed dependencies and lockfiles, CI or tooling
configuration, and files the spec never mentions. The pull request repeats the list. `/wl-plan` follows the guide in
`skills/wl-plan/references/spec-guide.md`.

When the work has an issue, `wl plan start --issue <n>` reads it with `gh` and the spec starts
from it: the issue's criteria and wording stay, and any change is listed under
`## Differences from the issue`, which the pull request repeats.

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
   containing `` Branch pattern: `team/{slug}` `` wins over `branch` in `.wholeloop/config.json`.
3. **Per-user preferences.** A personal branch pattern or approvals level fills a gap in the
   repository's settings. Set it with `wl config set branch "mine/{slug}" --user` or use
   `--user` with `approvals`.
4. **Defaults.** With no branch rule or setting, use `{type}/{issue}-{slug}`.

Use `` Approvals: `spec-and-result` `` in a guide to require review of both the spec and result.
A guide can add an approval. Skipping one requires an explicit approvals preference from the
person. Use `` Commit cadence: `single` `` or `` Commit cadence: `small` `` to describe how to
group work. Every commit still needs the checks and approval that apply to it.

`wl rules` and `wl doctor` report conflicting declarations and the source that takes precedence.
`Rules:` marks the source applied to each decision. `wl config show` names the source of a
repository-controlled setting, and `wl config set` points to the rule when it owns the value.

`wl pr` fills the repository's template with the recorded reason, visible behaviour and files,
and verification. It removes template comments and names missing information the person provides,
such as screenshots. The full recorded description follows under **wholeloop**. Without a template
it uses the usual description. It suggests reviewers from CODEOWNERS for the changed paths.
The person chooses whom to ask.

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
applicable knowledge and matching repository skills before work starts. A lesson about
checks can point to the knowledge file that holds commands or gotchas. For a hook
installed through a Husky shim, rules names the repository's own hook.

If `.wholeloop/config.json` is uncommitted when a build starts, review its diff and record
the person's choice with `wl build start <slug> --settings commit|use|leave`. The first
commits the chosen settings separately, the second checks using the chosen settings but
leaves them out of the commit, and the third builds without them. The last two use a
separate worktree to preserve the person's checkout. Skill and agent descriptions are matched to the planned paths and, after the build, the recorded changed paths. Dependency folders are excluded from guidance. Rules and doctor quote unread
guidance about committing and name possible conflicts with the approval setting.

## Connecting project tools

Run `wl config detect` to see recipes that match configured MCP servers, installed commands or
dependencies in the project's package, Ruby, Python and Go manifests. `wl doctor` ends with
the same suggestions for unbound points. Review the recipe, then run its apply command.

```sh
wl config apply http-page-weight
wl config show
```

Applying a recipe records the sources in `.wholeloop/config.json` and lists what it added or
kept. Add `--user` to write the per-user layer. Both forms keep existing bindings at their
destination and keep repository choices. Use `wl config bind <point> <channel> "<source>" --user`
to change an effective binding for yourself. `wl config show` lists the effective points.

| Point | What its source needs |
| --- | --- |
| `metric.<name>` | A command or client tool that reads a number with an optional unit, or where the person reads it |
| `flag.<name>` | A reader for exposure and, when available, the team's way to prepare a change |
| `comms.<audience>` | Where the team prepares a message for that audience |
| `prd.import`, `prd.publish` | Where a document is read or prepared for publication |
| `tasks.track` | Where slices are created and followed |

A `command` names a read command, `person` names its source or handoff, `client-tool` names a
tool, `repository-skill` names a repository skill, and `none` skips the point. Applying a
binding stores the declaration. Each step uses the channels it can verify.

The shipped examples read a page size with `curl` and `WHOLELOOP_PAGE_URL`, a seven-day
PostHog signup count with `POSTHOG_HOST` and `POSTHOG_PROJECT_ID`, and the `checkout` flag's
percentage of actors through Flipper in a Rails app using a `re:` selector. The analytics command reads
`POSTHOG_API_KEY` from its environment. Keep credential values in the existing login, keyring
or environment. Recipe files contain command and tool names, with environment references when
needed.

To add a recipe, put `recipe.json` under `.wholeloop/recipes/<name>/` in the repository or
`recipes/<name>/` in the per-user store. Repository recipes win over personal recipes, which
win over the bundle. Existing repository-level `recipes/<name>/recipe.json` files remain a fallback
within the repository layer. `wl config detect` and `wl doctor` report the source and reject invalid
recipes. See [Extending wholeloop](docs/extending.md) for a recipe, a client module and a
repository skill bound to a communication point, with worked examples.

Register a trusted client module personally with `wl config set client.<id> <path>`.
Client modules are executable and belong only in the per-user settings. A cloned repository
cannot declare one. `wl doctor <id>` reports the module's conformance checks before it is used.
The [adapter interface](adapters/README.md) describes the fields.

## Measuring an outcome

Bind the metric named by an approved Measurement plan or Success check. A command binding
prints a number, with an optional unit, on its last output line. A person binding names where
they read the value. `wl config show` lists both.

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
`at most baseline (+0%)` and `at least +20% relative`.

Unconfirmed person Success checks are listed by `wl learn` with their confirmation commands.
A learn decision needs those confirmations, or the person's decision note giving the reason
as `Not checked: <reason>`.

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
initiative merged first, `wl status` and `wl next` say so and print `wl build start <slug>
--update`. It merges origin's base branch into the build and leaves the merge uncommitted,
listing any conflicting files for the agent to resolve with its editing tool. `wl check --for`
refuses while a conflict marker remains, and `wl build commit` concludes the merge after a
passing check, with the base as its second parent, so `wl pr` pushes it without a force-push.
A follow-up made only to bring the base in does not count against the spec in `wl lessons`.

## Names

Work is named the way a team would name it. The branch is `<type>/<issue>-<slug>` when the work
has an issue (`wl plan start finance-tracker-cli --issue 42 "<idea>"`), and `<type>/<slug>`
otherwise. The commit subject and the pull request title are the same Conventional Commit line,
and an issue is linked with `Refs #42` in the commit and `Closes #42` in the pull request.

A build only ever creates its branch. If a branch with that name already exists, locally or on
`origin`, for example from an earlier run of the same work, `wl build start` refuses and says what
to do; it never adopts, renames or deletes it.

To use another branch pattern, set it in `.wholeloop/config.json`:

```json
{ "branch": "{type}/{issue}-{slug}" }
```

## Checks

`wl` proves a change with the commands your project already uses:

- One script that runs everything, if `package.json` has one: `check`, `ci`, `verify` or `validate`,
  in that order. It runs alone, because it usually already includes the others.
- Otherwise `typecheck` (or `types`, `tsc`), `lint` and `test`. npm's placeholder test script is
  ignored.
- Scripts run with the package manager your lockfile names (npm, pnpm, yarn or bun).

To choose the checks yourself, declare them; this writes `.wholeloop/config.json`, which overrides
detection:

```sh
wl config add-check test "npm test"
wl config add-check lint "npm run lint"
wl check --list
```

Commit the file, or leave it as the only change: `wl build start` then commits it on its own,
before the build, so it never mixes with the change being reviewed. The commit names what
changed, such as `chore(wholeloop): update the site setting`. When slices start from the same
uncommitted change, each branch carries that commit: `wl build start` and the pull request name
the other branch, and whichever merges second takes it in with nothing to resolve.
`wl check --list --for <slug>`
lists a build's checks and its criterion commands without running them or spending an attempt.
Inside a build worktree, `wl config` reads and writes that checkout's config. The build commits
those edits with its other changes. `wl check` warns when checks from the main checkout are
missing. Run `wl config copy-checks` from the worktree or `wl config copy-checks --for <slug>`
from the main checkout to bring in the missing names and keep the worktree's own commands.

A dependency needs only the manifest edit. The next `wl build start` or `wl check` for that
worktree reruns setup when its dependency files change, before a check attempt. Detected setup
refreshes the lockfile after a manifest-only dependency edit. Commit the resulting lockfile with
the manifest.

## Settings

Every preference has a default, and a repository changes only what it needs, with `wl config set`.
`wl config show` lists each setting and where its value comes from.

| Setting | Default | What it decides |
| --- | --- | --- |
| `approvals` | `spec-and-result` | How often the loop stops for the person |
| `branch` | `{type}/{issue}-{slug}` | The branch name for each build |
| `verify` | `standard` | How far the agent checks the person's criteria before handing over: `criteria` (not at all), `standard` (builds or runs the project, no browser) or `thorough` (also a browser for visual changes) |
| `limit` | `3` | Attempts per build, unless `wl build start --limit` says otherwise |
| `research-budget` | `30000` | The output tokens a researched brief may spend, such as `30000` or `30k`. `wl discover check` measures it from the client's records; `wl doctor <client>` says whether they can be read |
| `plan-budget` | `10000` | The output tokens a plan may spend, questions included, such as `10000` or `10k`. `wl plan check` measures it as `wl discover check` measures research; `wl plan approve` prints what was spent |
| `prd-budget` | `25000` | The output tokens an initiative may spend on its PRD, measured by `wl plan check` |
| `worktrees` | `on` | Whether a new build runs in its own worktree under `.wholeloop/worktrees/`, leaving your checkout untouched. `off` builds on your checkout, switching it to the build's branch |
| `setup` | `detect` | The command that installs what the checks need in a new worktree. `detect` uses the lockfile's, `none` runs nothing |
| `format` | `detect` | The command `wl check --for` runs before the checks, so a commit hook has nothing left to reformat: `detect` uses the package `format` script, `none` runs nothing. It lists the files it changed; `wl doctor` shows it |
| `worktree-links` | `none` | Ignored files to link, never copy, into a new worktree, such as `.env`, separated by spaces. Only paths git ignores are linked |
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
its authorized tracker item. A PRD, frame, release, rollout, learn decision and manual evidence
stay with the person. For a build, `wl policy review <slug>` records the person's review on the
checked tree. Use `--finding "<open finding>"` to keep a finding open. `wl build commit --by policy`
and `wl pr --ready --by policy` require passing checks and a clear review of that exact tree.
Status, the pull request and `wl policy report` identify the policy and its evidence. To replace
its recorded decision, use `wl policy override <slug> <point> --note "<why>"`.

Only your explicit `--comment` grant can allow one tracker comment per item at its stop.

### Run while away

Use `wl run <slug>` to continue a change, or `wl run --idea "<text>" --type fix` to
start one. Set `run-client` and `run-model` with `wl config set`, or select them for
one run with `--client` and `--model`. Use `wl config set run-client <id> --user` and `wl config set run-model <model> --user` for personal defaults. Headless plans and builds use their own worktree. The turn reads its spec and tracker item at relative paths in that checkout, with the main work folder synchronized by `wl`. A
planned endpoint requires an approved spec and a built endpoint requires a checked
commit. With an initiative, the run selects a slice whose prerequisites are recorded.

Each turn works on one step. The run reads its records to choose the next step.
It stops at the endpoint, on a refusal or a question, when a limit is reached, or
when the client fails or times out. The report lists each step, the recorded
decisions with their evidence, wall time, first-reply input tokens when recorded, and output tokens. `wl doctor <client>` shows the sample plan prompt and skill sizes and flags obsolete `wl-` skills. Headless skill permissions list the shipped names. A refused compound `wl` command gets one fresh turn with a correction to use plain commands; another refusal stops the run. `wl status`
shows the active or stopped run. An unavailable token cost stops further work.

The grant and show reports name repository approval rules that narrow a grant, and the practical endpoint. Repository settings take precedence over personal settings. A ready endpoint requires a clear recorded review. If a checked draft has an open `wl policy review <slug> --finding "<finding>"`, resume with `wl run <slug>` to rework the same branch within the remaining policy attempts.

Answer a stopped plan or build from your own terminal with `wl run <slug> --reply "<answer>"`.
The reply resumes the native session and is checked against the spec or checked
result it was asked about. Use `wl run <slug>` again after resolving a stop that
does not need a reply. For a ready decision, review the named committed tree and reply `approve` from your terminal, or record the finding with `wl policy review`.

### Take work from a tracker

Bind `tasks.queue` to a command that prints a JSON list or one JSON object per
line. Items carry `id`, `title`, `body` and an HTTP link in `url`. Apply
`wl config apply github-issues` to use open issues labelled `wl-autonomous`.
Give each item written acceptance criteria. The run slug comes from the title and the branch uses the repository’s naming pattern with the item number when available. A verified issue in the same repository adds `Closes #<number>` to the commit and pull request. Other tracker items are linked by URL. Use a `Type: fix` line when the
policy covers several kinds. An initiative item can name its existing plan with
`Initiative: <slug>` and `Slice: <slug>`.

Grant the policy after choosing the queue. For example, use
`wl policy grant --until draft --points spec --runs 3`. Run `wl factory` to
take untaken items in their own worktrees. Use `--parallel <n>` to set the
maximum concurrent runs up to the daily allowance. Work that needs an answer
stays available for the person, and intake moves on to the next item.

Use `wl factory stop` to stop taking items while active work finishes.
`wl factory report [--since <date>] [--json]` shows the recorded endpoint and
pull request, decisions with their evidence, stops and cost. `wl status`
shows the current factory state. A changed queue binding needs a fresh grant.

With `--until integrated --integration <branch>`, reviewed ready work advances
the named branch in order. The factory uses fast-forwards so the resulting tree
is the one that passed checks and review. If the branch diverges or a change
needs an update, the factory leaves it for the person to reconcile and recheck.
A dependent slice can use an earlier slice on that branch. One draft pull
request carries the integrated items to the person for review.

Tracker comments need both `--comment` in the grant and a separate
`tasks.comment` command binding. The GitHub recipe supplies both bindings.
The comment command reads `WHOLELOOP_TASK_ID`, `WHOLELOOP_TASK_URL` and
`WHOLELOOP_TASK_COMMENT` from its environment. The factory reserves one
attempt for each item before sending, so an uncertain response cannot produce
a second comment.

## Commit hooks

Every commit `wl` makes goes through the repository's `pre-commit` and `commit-msg` hooks, found
where git looks for them, including `core.hooksPath` as husky sets it. If a hook fails, nothing is
committed and `wl` shows its output. If `pre-commit` changes a file, for example by formatting it,
nothing is committed either: the change is kept, and the checks run again with `wl check`, so the
commit still holds exactly what passed. A `commit-msg` hook may rewrite the message.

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
rule. OpenCode runs every shell command without asking unless a rule says otherwise, so its
install prints two rules in order: every shell command asks, then `wl *` is allowed. `wl doctor
opencode` reports whether other shell commands ask, and that a running OpenCode service keeps
the configuration it started with until it restarts. See the [Codex sandbox settings](adapters/codex/README.md#sandbox-permissions) and
[OpenCode permissions](adapters/opencode/README.md#sandbox-permissions) for details.
`wl doctor` reports
the current session and how it identified it. When one client starts another, the nearest
recognised client process wins and doctor lists the other session variables it ignored. If
neither process can be identified, events carry no session and `wl cost` falls back to time.
Run `wl doctor <client>` to check one installation, see its skill prompt and guidance, and
verify that the current session can be read for the cost report. It also shows the client's
permission notes when available.

## Permissions

If a command is refused, the skills ask for the exact command they need, explain why and wait.
The refusal covers the same work through a binary, a package runner or script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call. Research,
framing and planning edit only the file for their step, inside the repository. Review and learn
read the repository without editing files.

## JSON contracts

Commands with `--json` print one object, identified by its `schema` field, such as
`wholeloop/status@1` or `wholeloop/error@1`. The package ships the matching JSON Schemas
under [`schemas/`](schemas/), one file per versioned name. A schema describes every field
that version can emit, including which ones may be absent.

Adding an optional field keeps the version. Removing or renaming a field, or changing its
type or meaning, requires the next version. A command may offer both versions for one
release when a consumer needs time to switch. Readers can ignore optional fields introduced
after the schema copy they use.

The event log uses `wholeloop/event@1`. If a line fails validation, it is skipped during
projection. `wl status` and `wl doctor` report the run and line, also under `invalidEvents`
in JSON. An incomplete final line from an interrupted append is tolerated.

Run `npm run schemas` after changing a contract. The gate checks the published files against
their declarations and compares them with committed versions.

## Development

```sh
npm run check   # lint, typecheck, build and tests; ends with CHECK PASS or CHECK FAIL
```

`npm ci` installs a `pre-push` hook that runs the same check. See `AGENTS.md` for conventions.
For serial cases that start from the same real build, the test fixtures restore the checkout,
event log and local origin before each case. The smoke harness test still runs both scenarios
with a local client fixture. Use `npm test -- --reporter=json --outputFile=/tmp/wholeloop-tests.json`
for per-file timings.
See [measurement](measure/README.md) for running a milestone smoke test on the fixture project,
selecting a model and reading the report.

## License

MIT
