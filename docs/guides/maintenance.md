# Let routines propose maintenance

Have the small work that nobody asks for proposed on its day.

## Turn on a routine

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
[extending guide](../extending/routine.md#the-file) shows how to write a routine.

<!-- navigation: npm run docs writes it -->

---

[← Turn what goes wrong into tasks](signals.md) · [All the pages](../README.md) · [Answer a run →](answer.md)
