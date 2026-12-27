<img src="docs/images/icon.svg" alt="" width="72">

# wholeloop

**Take an idea to a reviewed pull request with a coding agent, and have proof that it works.**

[![Check](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml/badge.svg)](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml)
[![Node.js 22.13 or newer](https://img.shields.io/badge/node-%E2%89%A5%2022.13-4e2a8e)](https://nodejs.org)
[![MIT](https://img.shields.io/badge/license-MIT-4e2a8e)](LICENSE)

![A recording of wl tour. An invented change gets its spec, the model says that all tests pass, wl runs them, finds one that fails and commits nothing. Then the change is corrected, reviewed, proposed and measured](docs/images/tour.svg)

That is `wl tour`, with everything real but the model and the code host. It needs no account, and it leaves nothing behind.
The same steps, as text:

1. **Spec.** Titles keep repeated spaces. Two criteria, each with its test. You approve it.
2. **Build.** The model says "Done, all tests pass." `wl` runs them, one fails, and nothing is committed.
3. **Build again.** It is corrected, and both criteria pass.
4. **Review.** One problem is found and corrected. `wl` commits exactly what passed.
5. **Draft.** The pull request has the evidence of each criterion.
6. **Result.** After the release, a number says whether it helped.

## The loop

![Research, frame, plan, build, review, pull request, release and learn, one after another and back to the start. A model does each step, wl checks it and records it, and you decide in six of them](docs/images/loop.svg)

You can start at any step and leave after any other. Most changes start with a plan. Each step has
[its own page](docs/README.md#the-steps).

## Try it

You need Node.js 22.13 or newer, and Git.

```sh
git clone https://github.com/dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link
wl tour
```

Then, in a project of yours:

```sh
wl setup
wl setup --try
```

The first one asks what your project does not say, and writes nothing until you accept. The second one proves that a change
can be built there.

Now open your client in that project and give it an idea:

```text
/wl-plan Collapse repeated spaces in titles
```

It writes a short spec for you to approve, and says what comes next. [Getting started](docs/getting-started.md) goes with you
up to the pull request.

## Why you can trust the result

A model says that it is done. `wl` is an ordinary program, and it looks for itself:

![When a model says that all tests pass, wl runs the checks itself. When it says that it added a test, wl runs it without the change too. When it says what it changed, wl commits exactly the files that passed. When it says that it reviewed the work, wl counts the problems and the score](docs/images/trust.svg)

- It works with **the checks that your project already has**, in any language.
- Everything is recorded **on your machine**, also what failed. `wl` sends it nowhere.
- Each decision has the name of whoever took it. `wl` never says that you approved what a policy did.

[How each criterion is proven](docs/reference/evidence.md) has the details, and
[the proof of a change](docs/guides/proof.md) is a page that somebody else can check.

## How much it decides alone

![Four ways of working. With you at each step, you decide the spec, the result, the merge and whether it helped. With you on the spec, wl decides the result. With drafts while nobody is there, a policy decides the spec and the result. In a factory that never stops, a policy decides the four](docs/images/who-decides.svg)

`wl setup` proposes the second way. Take the first one while you get to know it. When you want more, `wl policy rehearse` shows what a policy would do, in an invented project and
before you give it. [Give a policy and try it first](docs/guides/policy.md) explains it.

## What it works with

| For | It works with |
| --- | --- |
| **Clients** | Claude Code, Codex and OpenCode. The skills have the same names in the three |
| **Code hosts** | GitHub with `gh`, and GitLab with `glab` |
| **Tasks** | GitHub issues, or [any tracker with a command or an API](docs/extending/tracker.md) |
| **Your project** | Any language and any tool, as long as a command can say whether it works |
| **Your computer** | macOS and Linux |

The factory needs GitHub for now. [Recipes](docs/extending/recipe.md) connect the metrics, flags and notifications that you
already use.

## Where to go next

| You want to | Go to |
| --- | --- |
| Make a first change | [Getting started](docs/getting-started.md) |
| Know what a step does | [The steps](docs/README.md#the-steps) |
| Let it work while you sleep | [Give a policy and try it first](docs/guides/policy.md) |
| Give it the tasks of a tracker | [Take tasks from a tracker](docs/guides/queue.md) |
| Have a change reviewed by several readers | [Review from several angles](docs/guides/angles.md) |
| See all your work in one page | [Follow the work](docs/guides/follow-the-work.md) |
| Look something up | [Commands](docs/reference/commands.md), [settings](docs/reference/settings.md) and [every page](docs/README.md) |

Plans and decisions are in the [issues](https://github.com/dreamingechoes/wholeloop/issues), and [CONTRIBUTING.md](CONTRIBUTING.md)
goes from a clone to a pull request. The license is [MIT](LICENSE).
