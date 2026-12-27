# Command reference

Generated from the CLI usage. Run `npm run docs` after changing a command.

Use `wl --help` for the command list, `wl <command> --help` for its usage, and `wl --version` for the installed version.

From a client, use the skill of a step. For example, `wl view` in a terminal is `/wl-view` in Claude Code, `$wl-view` in Codex and `@wl-view` in OpenCode.

<!-- contents: npm run docs writes them -->
- [Get ready](#get-ready)
- [Follow the work](#follow-the-work)
- [Take a change to its pull request](#take-a-change-to-its-pull-request)
- [Reach a result with several changes](#reach-a-result-with-several-changes)
- [Release and learn](#release-and-learn)
- [Let it work alone](#let-it-work-alone)
- [Settings](#settings)
<!-- end of the contents -->

## Get ready

### wl tour

See one invented change go from its idea to its result, in a minute

```text
wl tour [--alone] [--keep] [--json]
```

### wl setup

Get this repository ready for its first change

```text
wl setup [--page | --json]
wl setup --apply <code> [<choice>=<value>|<choice>=none ...] [--shared] [--preview] [--json]
wl setup --try [test-report=<file>|test-format=<lines>] [--shared] [--json]
```

### wl doctor

Check that wl, the skills and the store are ready

```text
wl doctor [<client> | --all] [--json]
```

### wl install

Install the skills into a coding agent

```text
wl install <client> [--scope user|project] [--json]
```

### wl uninstall

Remove the skills that wl install wrote

```text
wl uninstall <client> [--scope user|project] [--json]
```

## Follow the work

### wl next

Say what to do next in this repository, and the command for it

```text
wl next [--json]
```

### wl status

Show where each piece of work is

```text
wl status [--all] [--json]
wl status <slug> [--json]
```

### wl view

See all the work of every project in a page

```text
wl view [<slug>] [--no-open]
wl view --json
wl view <slug> --to <file> [--with output [--yes]] [--json]
wl view <slug> --json [--with output]
wl view --verify <file> [--again [--yes]] [--json]
```

### wl log

Tell what happened since you last looked, or the story of one item

```text
wl log [<slug>] [--since <date>] [--json]
```

### wl open

Show where a piece of work is, open it, or take its document out

```text
wl open <slug> [--editor] [--json]
wl open <slug> --print
wl open <slug> --to <file> [--json]
```

### wl cost

Report what each step of a run cost, from the client session files

```text
wl cost [<slug>] [--json]
wl cost --by <difficulty|angle> [--json]
```

## Take a change to its pull request

### wl discover

Research a question into a sourced brief, within a token budget

```text
wl discover start <slug> "<question>" [--sources <names>] [--guide <name>] [--json]
wl discover angle <slug> [<name>] [--source <source> "<question>"] [--skip "<why>"] [--json]
wl discover run <slug> [--client <id>] [--model <id>] [--json]
wl discover ask <slug> <source> "<query>" [--json]
wl discover check <slug> [--json]
wl discover finish <slug> [--without <source> --note "<why>"] [--json]
wl discover verify <slug> [--json]
wl discover result <slug> <finding|answer> <supported|unsupported|unchecked> [--note "<what the source says>"] [--json]
```

### wl frame

Frame a problem, and record whether to go ahead, hold or drop it

```text
wl frame start <slug> [--from <brief>] [--guide <name>] "<problem>" [--json]
wl frame decide <slug> go|hold|drop --note "<why>" [--json]
wl frame decide <slug> --against go|hold|drop [--json]
```

### wl plan

Start, check, review and approve a spec, or publish a PRD

```text
wl plan start <slug> [--type <type>|initiative] [--issue <n>] [--from <problem>|<brief>] [--after <slug> [--error <id>]] [--for <goal>] [--lesson <id>] [--in <initiative>] [--prd <path>] [--guide <name>] "<idea>" [--json]
wl plan check <slug> [--json]
wl plan review <slug> [--rounds <n>] [--client <id>] [--model <id>] [--json]
wl plan reserve <slug> [--write | --check | --last | --more | --accept "<why>"] [--json]
wl plan approve <slug> [--by policy] [--accept "<why>"] [--json]
wl plan publish <initiative> [--create] [--json]
```

### wl build

Start, finish or commit the build of an approved spec

```text
wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update] [--settings commit|use|leave] [--guide <name>]
wl build finish <slug>
wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy]
wl build note <slug> "<cause>"
wl build answer <slug> <finding> "<reason>"
wl build answer <slug> <finding> --spec "<what it has to decide>"
wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>"
wl build remove <slug> <path>... [--keep] [--json]
```

### wl check

Run the repository's own checks and summarise failures

```text
wl check [--list] [--bail] [--timeout <seconds>] [--json] [--for <slug>]
```

### wl confirm

Record a check the person made

```text
wl confirm <slug> "<criterion>" --note "<what the person saw>" [--not | --not-met] [--json]
```

### wl review

Review a pull request or branch, and record what it finds

```text
wl review run <slug|branch|pull request> [--angles <name,name>] [--client <id>] [--model <id>] [--json]
wl review show <slug|branch|pull request|id> [--json]
wl review angles [<name> [--default]] [--plan] [--json]
wl review accept <slug> --note "<why>" [--json]
wl review start <target> [--json]
wl review finding <id> --file <path> --line <n> --note "<finding>" [--json]
wl review finish <id> [--post] [--json]
```

### wl prepare

Hand preparation to a repository skill and record its local draft

```text
wl prepare <slug> <point> [--activity <name>] [--json]
```

### wl pr

Open or update a pull request, mark it ready, or read its feedback

```text
wl pr <slug> [--ready [--by policy] | --update [--section "<name>" --note "<text>"]] [--no-wait] [--json]
wl pr <slug> --status [--json]
wl pr start <branch> [--issue <number>] [--as <slug>] [--json]
```

### wl done

End work with its decision or its approved spec

```text
wl done <slug> [--note "<why>"] [--json]
```

### wl drop

Drop work before its merge and show what it left

```text
wl drop <slug> "<reason>" [--json]
```

## Reach a result with several changes

### wl goal

Agree a result with its number, and see how far it is

```text
wl goal start <slug> "<what should be true>" [--json]
wl goal check <slug> [--metric <name> --value "<number>"] [--json]
wl goal approve <slug> [--json]
wl goal [<slug>] [--json]
wl goal <slug> --continue "<idea>" [--json]
wl goal <slug> --allow <attempt> [--json]
```

## Release and learn

### wl release

Record a merge, and write the release notes of the change

```text
wl release <slug or pull request> [--json]
```

### wl rollout

Read flag exposure and prepare the next rollout step

```text
wl rollout <slug> [--exposure <percent> | --decision widen|hold|rollback|adopt|restore --note "<why>" | --applied [--exposure <percent>] | --sent <audience> --note "<where and when>" | --decline-binding --note "<why>"] [--json]
wl rollout start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
```

### wl learn

Check whether a released change succeeded, and record the decision

```text
wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]
wl learn start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
wl learn <slug> --against keep|iterate|remove [--json]
wl learn <slug> --rehearse [--json]
wl learn <slug> [--baseline] [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]
wl learn <slug> --board [--create | --at <url>] [--json]
wl learn <slug> --errors [--json] | wl learn <slug> --error <id> --known --note "<why>" [--json]
wl learn <slug> --next-task [--create] [--json]
```

### wl lessons

Find recurring patterns across recorded runs, with their evidence

```text
wl lessons [--all] [--json]
wl lessons --retire <build> --note "<why>" [--json]
```

### wl clean

Remove the worktree and branch of a finished build, or old folders

```text
wl clean <slug> [--discard] [--json]
wl clean [--old-folders] [--json]
```

## Let it work alone

### wl policy

Grant, inspect or revoke a repository policy

```text
wl policy grant [--preset overnight|week] [--until planned|built|draft|ready|integrated|merged|released|exposed|learned] [--integration <branch>] [--points <list>] [--kinds <list>] [--paths <list>] [--forbid <list>] [--attempts <n>] [--max-diff <n>] [--runs <n>] [--tokens <run,day>] [--hours <run,day>] [--expires <days>] [--review person|angles] [--check-changes] [--questions person|model] [--criteria person|proposed] [--comment] [--move] [--maintain <routine>=<n>,...] [--signals <source>=<n>,...] [--goals <goal>=<n>,...] [--merges <n>] [--revert] [--expose <flag>=<percent>,...] [--follow-ups] [--iterations <n>] [--isolated] [--reserved] [--preview] [--json]
wl policy rehearse [<options of grant>] [--read] [--json]
wl policy show|revoke [--json]
wl policy extend [--expires <days>] [--json]
wl policy report [--since <date>] [--json]
wl policy review <slug> [--finding "<open finding>"] [--json]
wl policy override <slug> <point> --note "<why>" [--json]
```

### wl run

Advance a run under the repository’s policy

```text
wl run <slug> [--reply "<answer>"] [--client <id>] [--model <id>] [--guide <name>] [--json]
wl run --idea "<text>" --type <kind> [--client <id>] [--model <id>] [--guide <name>] [--json]
```

### wl factory

Take queued items through the repository policy

```text
wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]
wl factory --watch [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--json]
wl factory --watch --stay [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]
wl factory next [--json]
wl factory accept <task> [--preview] [--json]
wl factory report [--since <date>] [--json]
wl factory stop [--json]
wl factory start [--json]
wl factory service [status] [--json]
wl factory service install [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--apply] [--json]
wl factory service remove [--apply] [--json]
wl factory service check [--client <id>] [--model <id>] [--json]
```

### wl answer

Answer a parked run, for the factory watch to resume it

```text
wl answer <slug> "<answer>" [--json]
```

### wl maintain

See the maintenance that routines propose, and start or dismiss it

```text
wl maintain [<routine>] [--json]
wl maintain show <routine> <id> [--json]
wl maintain start <routine> <id> [--json]
wl maintain dismiss <routine> <id> --reason "<why>" [--json]
```

### wl signals

See what goes wrong in your product, and make tasks of it

```text
wl signals [<source>] [--json]
wl signals --explain <id> [--json]
wl signals show <source> <id> [--json]
wl signals send <source> <id> [--create] [--json]
wl signals start <source> <id> [--json]
wl signals dismiss <source> <id> --reason "<why>" [--until <YYYY-MM-DD>] [--json]
```

## Settings

### wl config

Declare the checks and set the preferences for this repository

```text
wl config add-check <name> "<command>" [--replace] [--shared] [--json]
wl config set <approvals|branch|verify|limit|research-budget|research-sources|plan-budget|prd-budget|goal-readings|goal-patience|goal-files|chain|checkpoints|site|preview-header|run-client|run-model|plan-client|plan-model|build-client|build-model|build-easy-client|build-easy-model|build-hard-client|build-hard-model|escalate|guides|run-review|review-client|review-model|review-angles|review-parallel|review-minimum|review-rounds|reserved-rounds|reserve-client|reserve-model|reserved-limit|reserved-for|plan-angles|plan-minimum|plan-rounds|decision-against|against-client|against-model|review-refute-client|review-refute-model|verify-research|research-angles|research-parallel|research-required|research-client|research-model|worktrees|workspace|spec-template|prd-template|pr-template|issue-template|signal-template|attribution|signals-action|signals-details|signals-interval|queue-order|queue-priorities|queue-incomplete|queue-states|queue-assigned|queue-authors|queue-signals|queue-goals|factory-interval|factory-parallel|factory-restarts|factory-pause-after|factory-fallback|merge-method|merge-wait|merge-watch|expose-wait|expose-interval|policy-person|policy-rehearsal|proof-folder|notify-about|notify-before|notify-quiet|notify-summary|terminal|agent-programs|setup|format|worktree-links|turn-env|check-files|rewritten-files|test-paths|test-report|test-format|host|app-start|app-ready|app-timeout|test-sensitivity> <value> [--user | --shared] [--json]
wl config set review.<angle>.<client|model|minimum> <value> [--user | --shared] [--json]
wl config set signals.<source>.<when|ignore|urgent|per-day> <value> [--user | --shared] [--json]
wl config set client.<id> <path> [--json]
wl config show [--all] [--json]
wl config personal [--json]
wl config copy-checks [--for <slug>] [--json]
wl config bind <point> <channel> ["<source>"] [--args '<json>'] [--value '<path|re:pattern>'] [--fields '<json>'] [--change "<template>"] [--about "<what for>"] [--repeatable] [--user | --shared] [--json]
wl config apply <recipe> [--value <name>=<text>]... [--user | --shared] [--json]
wl config detect [--json]
```

### wl guides

Show the guides of each step and which model reads each one

```text
wl guides [<name> <step>] [--json]
```

### wl rules

Show the repository's guidance, templates, ownership and skills

```text
wl rules [--step plan|build|commit|pr|release|review] [--for <slug>] [--json]
```

### wl template

Show the template that a spec, PRD, issue or pull request follows

```text
wl template <spec|prd|pull-request|issue|signal> [--default] [--json]
```

### wl repo

Link the recorded work of a repository again after moving it

```text
wl repo moved <old-path> [--json]
```

<!-- navigation: npm run docs writes it -->

---

[← Rules and templates](../guides/rules-and-templates.md) · [All the pages](../README.md) · [Settings →](settings.md)
