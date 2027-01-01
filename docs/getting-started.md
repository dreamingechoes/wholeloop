<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **Getting started**

# Getting started

You will have `wl` on your machine, a repository ready for it and a first change in a draft pull request.

**It is not 1.0 yet**, so a new version can change what you read here. OpenCode is *experimental*, and can change more. [What
1.0.0 has to prove](https://github.com/dreamingechoes/wholeloop/issues/778) has what is missing.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Install it](#install-it)
- [See one change first](#see-one-change-first)
- [Get a repository ready](#get-a-repository-ready)
- [See who will work](#see-who-will-work)
- [Your first change](#your-first-change)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- Node.js 22.13 or newer, and Git.
- A [client](concepts.md#client) where you talk to a model: Claude Code, Codex or OpenCode (*experimental*).
- For the pull request, `gh` or `glab` with your account signed in. `wl tour` needs neither an account nor a client.

## Install it

```sh
git clone https://github.com/dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link
wl --version
```

`npm link` puts `wl` on your PATH, and the last line prints its version.

## See one change first

```sh
wl tour
```

In less than a minute, an invented change goes from its idea to its result. You see `wl` refuse a change that a model said
was done and was not. A script plays the model, so there is no account and no cost. Everything happens in a temporary folder
that is removed at the end.

## Get a repository ready

In the Git repository where you want to make a change:

```sh
wl setup
```

It reads the repository and asks only what it does not say. Any language and any tools are fine. `wl` needs one thing: a
command that ends with 0 when a change is right.

![A recording of wl setup in an invented repository: what is ready, its questions with their recommended answers, and everything that it will write](images/setup.svg)

| It asks | What your answer decides |
| --- | --- |
| Which command proves that a change works | The [checks](concepts.md#check) that every change has to pass. It offers the ones that it finds, each with its file |
| What has to run first in a new copy | How a [worktree](glossary.md#t-to-z) is prepared, such as installing the packages |
| How you want to work | With you on the spec and on the result, with you only on the spec, or alone within the limits of a [policy](concepts.md#policy) |
| Which clients can work here | `wl` starts no other in this project. [Each step can have its own](guides/models.md) |
| Who does what | One client and its default model for everything, or [others for some steps](guides/models.md) |
| Where the tasks are | Only when you have a [tracker](guides/queue.md) that `wl` can read |

Type the number of an answer, or press Enter for the one that it recommends. Then it shows everything that it will write, and
writes it when you type `y`. Where there is nobody to ask, as in a pipe, it prints its choices with the command that applies
them.

To begin, the command that you run yourself and your client are enough. The way that it recommends asks you about the spec and
not about the result. Choose the first one to see both. Then prove that a build can work here:

```sh
wl setup --try
```

That runs your checks in a copy of the main branch, and says what is missing when they cannot run.

At the end, `wl setup` puts [the skills](reference/skills.md) in your client and prints a [permission
rule](glossary.md#g-to-p). Add it to the file that it names, next to what is there, and restart the client. It lets
the client run `wl` without asking you each time.

You can answer the same questions in your client, with `/wl-setup` in Claude Code, `$wl-setup` in Codex or `@wl-setup` in
OpenCode (*experimental*). The client needs the skills first: `wl install <claude|codex|opencode>` puts them
there, once for every repository.

## See who will work

```sh
wl flow
```

It reads your settings and prints a line for each phase: who works in it, how many at once and what sends the work back. It
starts no client and costs nothing. You begin with the light flow, where one model works and your checks decide.

The full flow adds readers who did not write the change. They look at the plan, ask whether the result
is what you asked for, and review the code. It can cost several times more. To turn it on, and to go back:

```sh
wl config set flow full --user
wl config set flow light --user
```

[A change through the full flow](stories/full-flow.md) shows what happens in each phase.

## Your first change

Take something small, such as collapsing the repeated spaces of a title.

1. **Plan it.** Type `/wl-plan Collapse repeated spaces in titles` in Claude Code, `$wl-plan …` in Codex or `@wl-plan …` in
   OpenCode (*experimental*). The model reads the code, asks what it needs and writes a [spec](concepts.md#spec).
2. **Approve it.** Read the goal and the criteria. Say yes, or what to change.
3. **Build it.** Run the command that the plan gives you, as in `/wl-build title-spaces`. The change is made in a folder of
   its own, and `wl` runs your checks. What does not pass is not committed.
4. **Look at the result**, and approve it when your settings ask for it. The draft pull request opens after that.
5. **Review it** in a new session, with `/wl-review title-spaces`. Then you merge it.

At any moment, `wl status` says what needs you and `wl next` gives the next command. `wl view` opens all of it in your
browser.

## What can go wrong

| What you see | What to do |
| --- | --- |
| Something of your machine is missing | `wl doctor` names it, with the command that solves it |
| Your client asks for permission each time | Add the rule that `wl setup` printed, then restart the client |
| The checks fail in `wl setup --try` | They fail on your main branch too. Correct that first, because every change is compared with it |
| `wl` cannot say which tests ran | [Teach it to read them](reference/evidence.md#the-evidence-of-a-test-in-any-stack) |

## Next

- [Your first change](stories/first-change.md), followed from an empty terminal to its pull request
- [Every step](README.md#the-steps), one page each
- [Give a policy and try it first](guides/policy.md), to have some of it done without you

<!-- navigation: npm run docs writes it -->

---

[All the pages](pages.md) · [Philosophy →](philosophy.md)
