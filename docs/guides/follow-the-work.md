# Follow the work

Know what needs you, what happened and what comes next.

<!-- contents: npm run docs writes them -->
- [What comes next, what needs you and what happened](#what-comes-next-what-needs-you-and-what-happened)
- [Seeing all the work in a page](#seeing-all-the-work-in-a-page)
- [Deciding about a change that stopped](#deciding-about-a-change-that-stopped)
<!-- end of the contents -->

## What comes next, what needs you and what happened

`wl next` says what to do next in this repository, with its command: work in progress first (a spec
to approve, a build, a commit without its pull request), then a pull request to record once merged,
then a release waiting for its decision, then the next slice of an initiative once the earlier ones
are merged, and otherwise an idea to plan.

The oldest comes first, and the rest at the same level are counted. With `chain` on, an action that
needs nothing from the person until its own decision point (building, opening the pull request,
planning a slice up to its approval) adds `Follow it now.`, and the agent goes on without asking.

`wl next` looks through those levels first for work this session can do. Work whose latest step ran
in another recognised session appears with its command under `In other sessions:`, including pending
decisions. If every action is held elsewhere, it leads with the first of those actions.

The person can still choose its command; `Follow it now.` only applies to this session's work. The
rollout, checkpoints and decision of an approved initiative belong to no session, so every one
offers them.

Without checkpoints, the decision is offered once the rollout is complete, or once the slices are
merged when the initiative has a Success section and no flag. Until it is taken, `wl status` lists
it under what waits for you, as it does with the decision of any change and with a checkpoint whose
day came. Otherwise, an initiative whose slices are all merged or dropped shows as `done`.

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
The time of your last look is kept for each repository in your own store.

It moves only when `wl log` prints in your own terminal, so `--json`, `--since`, a script or an
agent that reads the log never hides anything from you. Both commands only read what `wl` recorded.
They ask nothing of the code host: `wl next` names a pull request that conflicts with its base.

`wl view` shows the work of every project in one page. [Seeing all the work in a page](#seeing-all-the-work-in-a-page)
says what it has.

`wl status` shows the latest run of each slug and says how many earlier runs it left out. `wl status
<slug>` shows one piece of work, with the slices and scopes of an initiative. `wl status --all`
lists the full history across repositories. `--json` keeps the full history in its scope and marks
earlier runs with `replaced: true`.

`wl status` names leftover build worktrees and offers `wl clean` for the ones a merged or dropped
run owns. Review a leftover without a recorded owner before removing it.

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
  has each [goal](goals.md#agree-a-goal), with its target as a line and what every attempt reached. The
  attempts that were not proposed are drawn apart.
- **Factory** has what it did in the last day, what stopped and how much of its limits is used.

![The results with invented changes: two helped, one did not and one is not known yet, each with its number before and after. Below them, a goal with three attempts](../images/view-results.png)

![The factory with invented work: how much of its limits is used, its turns during the night and the task that stopped](../images/view-factory.png)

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
script. Its sentences can be shown as they are. Reading changes no record, and it does not count as
a look at `wl log`. What cannot be read is named, and the rest is complete.

Costs come from the session files of the clients, which is slow, so the cost of finished work is
kept in your store. One look spends about five seconds on costs that were never read. The others say
`not ready`, and the next look goes on with them.

## Deciding about a change that stopped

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

<!-- navigation: npm run docs writes it -->

---

[← Learn from a change](../steps/learn.md) · [All the pages](../README.md) · [Split an initiative →](initiatives.md)
