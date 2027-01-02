# Security policy

`wl` runs commands and starts models on your computer, with your permissions. This page says how to tell us about a problem,
what we promise that cannot happen, and what we do not promise.

## Table of contents

- [Report a problem](#report-a-problem)
- [What happens then](#what-happens-then)
- [What we promise](#what-we-promise)
- [What we do not promise](#what-we-do-not-promise)
- [Which versions get corrections](#which-versions-get-corrections)

## Report a problem

**Please do not open a public issue.** [Open a private
report](https://github.com/dreamingechoes/wholeloop/security/advisories/new), which only you and the people who maintain
wholeloop can read. If you prefer a message, write to **[hi@dreamingecho.es](mailto:hi@dreamingecho.es)** with
`wholeloop security` in the subject. Tell us:

1. What somebody could do, and to whom.
2. How to reproduce it, with the commands and what they printed.
3. The version, from `wl --version`, and your system.

Leave out your keys and the content of your projects. An invented project that shows the same is best.

You do not need to be sure. A doubt that you explain is welcome too.

## What happens then

- **In five working days** we answer that we read it.
- Then we tell you whether we could reproduce it, and what we will do. If it takes time, we tell you that too.
- The correction and its explanation are published together. Your name is there, unless you prefer that it is not.

Until then, please do not publish it. If you think that people are in danger because of our silence, say so, and we will agree
on a day.

## What we promise

If you find a way around one of these, it is a security problem, and we want to know:

| Promise | Where it is explained | What proves it |
| --- | --- | --- |
| Only the files that passed the checks are committed | [What passed is what is committed](docs/reference/evidence.md#what-passed-is-what-is-committed) | [exact](test/build/exact.test.ts), [build-commit](test/build/build-commit.test.ts) |
| A decision is never recorded as yours when `wl` found that you did not take it | [What counts as your decision](docs/reference/decisions.md#where-you-can-decide) | [person](test/shared/person.test.ts), [heard](test/shared/heard.test.ts) |
| A model that `wl` starts cannot give a policy, or make one larger | [What each decision needs](docs/reference/decisions.md#what-each-decision-needs) | [person](test/shared/person.test.ts), [policy](test/policy/policy.test.ts) |
| A turn with nobody there receives only the variables of its list, and their values are not in the records | [Which variables it receives](docs/reference/turns.md#which-variables-it-receives) | [variables](test/run/variables.test.ts) |
| With a policy, no turn starts while something gets through its walls, unless the person said that it works without them | [Require walls that hold](docs/guides/isolation.md#require-walls-that-hold) | [isolation](test/run/isolation.test.ts) |
| A task, a comment or an error that somebody else wrote does not change the spec, the paths or the policy | [What a text from outside can do](docs/reference/turns.md#what-a-text-from-outside-can-do) | [stranger](test/factory/stranger.test.ts), [task-changed](test/factory/task-changed.test.ts) |

We also want to know about a path or a link that leaves the project, a text of others that reaches a shell, and a key that ends
in an argument, a record, a page or a message.

## What we do not promise

It is better that you know these before you trust it with something:

- **Without an environment of its own, a model can read what you can read.** So it is while you are there, and in a policy
  that you gave with `--without-walls`. [Limit
  what a turn can reach](docs/guides/isolation.md) says how to close your files and the network.
- **A program that wants to pass for you can do it.** What `wl` looks at stops mistakes and silent guesses. It does not stop
  somebody who already runs programs with your permissions.
- **What a model reads goes to its service**, as in any session of your client. `wl` sends nothing to us.
- **A model can believe something false** that a stranger wrote in a task. Read its change as you would read one from a stranger.
- **The checks of a repository are programs.** Do not run `wl` in a repository that you would not run the tests of.

A problem of a client, of a model or of a code host goes to whoever makes it. If you are not sure whose it is, write to us.

## Which versions get corrections

The last one that was published. Until there is a version 1.0, a correction can also change how something works, and its notes
say so. [What can change](docs/reference/stability.md) says what you can depend on, and that an update never makes a permission
larger.
