<img src="docs/images/icon.svg" alt="" width="72">

# wholeloop

**The flow around your coding model: research, plan, build, quality assurance, review and pull request. In that order every time, with you deciding or with nobody there.**

[![Check](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml/badge.svg)](https://github.com/dreamingechoes/wholeloop/actions/workflows/check.yml)
[![Node.js 22.13 or newer](https://img.shields.io/badge/node-%E2%89%A5%2022.13-4e2a8e)](https://nodejs.org)
[![MIT](https://img.shields.io/badge/license-MIT-4e2a8e)](LICENSE)

> **This is not 1.0 yet.** Until then, a new version can change the commands, the settings and how something works, and [its notes](CHANGELOG.md) will say so. [What 1.0.0 has to prove](https://github.com/dreamingechoes/wholeloop/issues/778) has what is missing.
>
> ***[Experimental](docs/reference/stability.md)*** is what can change most, and it is off until you ask for it: OpenCode, what a policy does after a pull request is ready, and the goals and the maintenance that start alone.

You bring an idea, the client that you already use and the model that you want for each phase. `wl`, a program with no model inside, takes the idea from one phase to the next:

| Phase | Who works | What sends it back |
| --- | --- | --- |
| **Research** | One reader for each source | A finding without its source |
| **Plan** | One writes the spec, and three look for what is wrong in it | A score under your minimum |
| **Build** | One writes the code and its tests | Your own checks |
| **Quality assurance** | Three who did not write it ask whether it does what was asked | A failure that `wl` could repeat |
| **Review** | One for each question: correctness, security, your rules and the tests | A score under your minimum |
| **Pull request** | `wl` opens the draft, with what it recorded in each phase | You, when you read it |

That is the **full** flow. The **light** one, which you get at first, has one model at work and your own checks. You can turn on each phase by itself, and `wl flow` shows who will work before you spend anything.

**We promise the way, and not better code.** Every phase happens, somebody who did not write the change looks at it, and what does not pass goes back. [What we have measured](docs/reference/measurements.md) has our numbers, also the bad ones.

It is a **harness** for Claude Code and Codex, and for OpenCode (*experimental*). Use one phase for a small job, all of them for a feature, or leave it working by itself as a small **software factory**.

## Table of contents

- [Why wholeloop](#why-wholeloop)
- [How it works](#how-it-works)
- [The loop](#the-loop)
  - [What it never does on its own](#what-it-never-does-on-its-own)
  - [Where to start](#where-to-start)
- [One change, step by step](#one-change-step-by-step)
  - [1. The idea becomes a plan](#1-the-idea-becomes-a-plan)
  - [2. The plan becomes code](#2-the-plan-becomes-code)
  - [3. Somebody else looks at it](#3-somebody-else-looks-at-it)
  - [4. You accept it](#4-you-accept-it)
  - [5. People get it](#5-people-get-it)
  - [6. You find out whether it helped](#6-you-find-out-whether-it-helped)
- [Three ways to use it](#three-ways-to-use-it)
- [Get started](#get-started)
- [Principles](#principles)
- [What it works with](#what-it-works-with)
- [Documentation](#documentation)

## Why wholeloop

Follow two people through the life of one feature. The first looks at the data before starting. The second opens the editor. They are now solving two different problems, and nobody will notice until the review.

The model gives each of them an answer. The first argues with it. The second accepts it. On the screen, both answers look equally finished.

The feature is merged. A month later, the first looks at whether anything changed. The second is already on the next one.

**The model was the same in every one of those moments. The process around it was not.** And they do not have to be two people: they can be you, on a calm Monday and on a rushed Friday.

A better model does not solve this, because everybody gets the same one on the same day. A faster tool gives you more of the process that you already have, also when you have none. That process usually lives in somebody's head: in a prompt that worked last week, in a checklist that one person remembers, in a long conversation that forgot its own decisions.

**wholeloop writes that process down and runs it the same way every time.** It fixes *the questions*: what to ask before building, what proves that it works, who decides, what *done* means. It leaves *the answers* to you and to your repository.

An agent is a model plus a harness. The model is rented, and it changes every few months. The harness is the half that is yours. [The whole idea](docs/philosophy.md) has a page of its own.

## How it works

wholeloop has two parts that work together:

- **Skills in your coding client.** Short instructions that your client loads, such as `wl-plan` or `wl-qa`. They use your model and your tools to ask questions, write a plan, edit code and look at it.
- **`wl`, a command-line program with no model inside.** It keeps the order, runs your checks, sets the limits and remembers every decision. These rules are code with tests, so they are the same the first time and the hundredth.

Three things follow from that:

- **Your work survives the conversation.** Close the client, open another one or restart the computer. The next session goes on from the last step, with everything that was decided.
- **Your repository leads.** Each step looks for the rules, the checks and the conventions that it already has, and follows them. Any language and any tool.
- **Nobody has to be believed.** When the model says that it is done, `wl` runs the checks and looks. What it saw is what counts.

## The loop

The flow is the middle of a longer path. It has **four parts**: *Define* what is worth building, *Build* it until it is proven, *Release* it with care and *Learn* whether it helped.

![The loop in four parts. Define: research, frame, plan and slice. Build: build, check, ask whether it is what was asked and review until green, then commit and pull request. Release: merge and roll out. Learn: measure and decide. What we learn feeds the next idea, and yellow marks where a person decides](docs/images/loop.svg)

The yellow marks are **where you decide**. They are always the same few places, so you know when you are needed and when you can leave.

### What it never does on its own

- Send a message to the people who use your product.
- Merge, release or give a change to more people, unless you wrote a policy that allows it (*experimental*).
- Say that you approved something when you did not.
- Send your code or your records to us. There is no server and no account.

### Where to start

Every step can be used alone. Nobody has to do the ones before it:

| You have | Ask for | You get |
| --- | --- | --- |
| An idea, or a small fix | [`wl-plan`](docs/steps/plan.md) | A short plan to approve, ready to be built |
| A problem that nobody has confirmed | [`wl-frame`](docs/steps/frame.md) | Who has it, what proves it, and your decision to go on, wait or drop it |
| A question | [`wl-discover`](docs/steps/research.md) | An answer where each finding names its source, and what nobody knows |
| Code or a pull request to look at | [`wl-review`](docs/steps/review.md) | Its problems, each one with its line, or none |
| Something that is already released | [`wl-learn`](docs/steps/learn.md) | What it changed, and your decision to keep, improve or remove it |
| A number to reach | [`wl-goal`](docs/guides/goals.md) | One change after another, measured, until it is there |

## One change, step by step

Let us follow one change through the whole loop. An application shows the dates of its invoices as `2026-12-07`. Some people read the day as the month, and they write to support.

The example is in Claude Code. In Codex, write `$wl-plan` where it says `/wl-plan`. In OpenCode (*experimental*), write `@wl-plan`. The words of a model are never the same twice, so take them here as an illustration.

### 1. The idea becomes a plan

You say what you want, as you would say it to a colleague:

```text
/wl-plan People read the dates of an invoice wrong. Write them in words.
```

The model does not start to code. It reads how your application shows dates today, and asks what your idea leaves open: *Is it only for invoices, or also for emails? Does anybody copy that date into another program?*

With your answers it writes a **spec**, a plan of less than a page:

```markdown
## Goal
Everybody reads the date of an invoice the same way.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
- [ ] The day is the same in any time zone — checked by test "same day everywhere"
- [ ] An invoice without a date says “No date” — checked by test "a missing date says so"
- [ ] An invoice is easy to read — checked by the person

## Success
- [ ] Few questions about dates — checked by metric "questions-about-dates" at most 2

## Out of scope
The dates of the emails.
```

Look at the end of each line. **Every criterion says how it will be proven**: by a test, by a number or by you. `wl` refuses a plan with a criterion that nobody could check, because that is where most misunderstandings hide.

> **You decide:** is this what you want? Say *yes*, or say what to change. Nothing is built before that.

### 2. The plan becomes code

```text
/wl-build clear-dates
```

`clear-dates` is the name that the plan gave to this change. From here you can do something else: it is built on its own branch and in its own folder, so yours stays as you left it.

The model writes the code and its tests. Then `wl` runs the checks of your project and looks at each criterion. The first time, something is wrong:

| | What `wl` saw | What the model did with it |
| --- | --- | --- |
| **Attempt 1** | Your tests pass. *Same day everywhere* fails | It read the failure: in New York, the invoice showed 6 December. It corrected how the date is read |
| **Attempt 2** | Everything passes, and the new tests **fail without the change** | It has nothing to correct |

That last detail matters. A test that also passes on the old code proves nothing, so `wl` runs the new tests on the old code to find out.

There is a limit of attempts. When they run out, it stops and shows you where it got stuck, instead of trying all night.

### 3. Somebody else looks at it

The model that wrote the code is the worst one to judge it. Two questions are left, and neither is for that model.

**Is it what you asked for?** `/wl-qa clear-dates` starts three readers with the plan and the change, and without the conversation. One of them tries a date that is there and is empty, and writes a command that shows what happens:

```text
An invoice without a date says “No date”: not met
It shows: undefined undefined 0
```

The test had only tried a date that is missing. `wl` runs that command itself, so nobody has to believe the reader. The change goes back to the build, and the same command has to pass after the correction.

**Is it well made?** `/wl-review clear-dates` reads the code with the rules of your repository, and says each problem with its file and its line. You can ask for one reader for each question, such as security or the tests, and say which score a change needs before it goes on.

### 4. You accept it

The build shows you what it has, criterion by criterion:

| Criterion | How it was proven |
| --- | --- |
| The month has its name | Its test passes, and fails without the change |
| The day is the same in any time zone | Its test passes, and fails without the change |
| An invoice without a date says so | Its test passes, and so does the command of the reader |
| An invoice is easy to read | **Yours to look at** |

> **You decide:** you open three invoices, you read them well, and you say *yes*.

`wl` commits **exactly the files that passed**. If one of them changed after the checks, even by a space, they have to pass again. Then it opens a draft pull request that already tells why the change exists, how each criterion was proven and what the review found. Whoever reads it does not start from zero.

### 5. People get it

You merge it. `wl` writes the release notes from what was proven, not from what somebody remembers.

If the change has a switch, `/wl-rollout clear-dates` goes with you step by step: first 5% of the people, then half, then everybody. Before each step, it puts the numbers that you chose in front of you.

> **You decide:** is it going well enough to give it to more people?

### 6. You find out whether it helped

A week later:

```text
/wl-learn clear-dates
```

The plan promised at most two questions a week about dates. `wl` reads the number of today from the place that you said, and puts it next to that promise:

| | Promised | Today | |
| --- | --- | --- | --- |
| **Questions about dates** | At most 2 | 1 | Met |

> **You decide:** keep it, improve it or remove it.

Your answer stays with its reason. And if the same mistake appears in several changes, wholeloop tells you, and suggests what to write in your repository so that it does not come back.

**That was the whole loop.** You wrote a handful of messages and took five decisions, with the merge. Everything between them, which is what a rushed Friday leaves out, was the harness.

## Three ways to use it

The same loop can be used in three ways. **They are not levels and they have no order.** Use the one that fits what you have in front of you, and change whenever you want:

![Three independent ways: in your client, in your terminal or as a factory. The three use the same loop and the same record](docs/images/ways.svg)

**In your client**, when you want to think with the model, decide each thing or do a single step. It is the example above.

**In your terminal**, when you know what you want and prefer to do something else. You write one command, `wl run clear-dates`, and there is no conversation: it calls the model that you chose for each phase, runs the checks and goes on. It stops at the first decision that is yours, and tells you how to answer. Write `wl policy grant --until draft` once before, which sets its limits and keeps every decision for you.

**As a factory**, when there is work waiting: the issues with a label or the errors of production. It can also start a goal, or the small maintenance that nobody does (*experimental*). `wl factory --watch` takes one task after another, and what needs you waits for you without stopping the rest.

What it may decide alone is in a [**policy**](docs/guides/policy.md) that you write: which decisions, which files, how many tokens and until which day. It begins with nothing allowed, and its turns work behind [walls](docs/guides/isolation.md) that `wl` tries first, unless you say that they go without them. `wl policy rehearse` shows how it would behave with an invented project, before you trust it with yours.

And because the record is the same, you can mix them. Plan a change with Claude Code in the morning, let `wl run` build it during lunch, and answer from Codex what the factory left for you.

## Get started

You need **Node.js 22.13** or newer, **Git**, and a coding client that already works: Claude Code, Codex or OpenCode (*experimental*). To open pull requests, also `gh` or `glab` with your account signed in.

### 1. Install it

```sh
git clone https://github.com/dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
npm link
```

The last line puts one command in your terminal, `wl`. It has no account and starts nothing by itself. To see it work before you touch a project of yours, `wl tour` takes one invented change through the loop, without a client and without a model.

### 2. Get your project ready

```sh
cd your-project
wl setup
```

`wl setup` reads the project and asks only what it cannot find out:

| It asks | Why |
| --- | --- |
| Which command proves that a change works | It is how everything will be checked. It proposes the ones that it finds |
| What a new copy of the project needs | Each change has its own folder, which may need its packages |
| How much you want to decide | The plan and the result, only the plan, or what your policy says |
| Which client and model do each step | One for everything is a good start |

Press Enter to accept what it recommends. At the end it shows every file that it will write, and writes nothing until you say yes. It also puts the skills in your client.

### 3. Try it before you trust it

```sh
wl setup --try
```

It copies your main branch, prepares it and runs your checks there, as a build will do:

```text
Tried main (9f2c41b) in a worktree of its own, now removed.
Nothing to install.
✓ test  node --test --test-reporter=spec  0.3s
A build can work here.
```

If something is missing, you find out now and not in the middle of a change.

### 4. Make a first change

Restart your client, open it in the project and ask for something small:

| Claude Code | Codex | OpenCode (*experimental*) |
| --- | --- | --- |
| `/wl-plan Remove the double spaces of a title` | `$wl-plan Remove the double spaces of a title` | `@wl-plan Remove the double spaces of a title` |

It asks, writes the plan and tells you what comes next. [Getting started](docs/getting-started.md) goes with you until the pull request.

### 5. See where everything is

```sh
wl view
```

It opens a page with the work of all your projects: what needs you first, how each change was proven, what it cost and whether it helped. [See all your work in a page](docs/guides/view.md) explains it. In the terminal, `wl status` says what needs you and `wl next` what to do now.

![The page of wl view with invented projects: what needs the person, a question about one change, the results and the factory](docs/images/view.svg)

## Principles

1. **Agent = model + harness.** The model is rented. The harness is yours, and it is what makes your results consistent.
2. **Ask, never guess.** What is missing becomes a question. What nobody knows stays written as unknown.
3. **Proof, not promises.** *All tests pass* is a sentence. A result counts when `wl` saw it, on the files that are committed.
4. **The same process, your content.** The order, the limits and the record are code. What each step writes is about your problem.
5. **Your repository first.** Its rules, its checks and its tools go before ours, whatever they are.
6. **People own every decision, at the moment or in advance.** Decide each time, or write a policy that decides within your limits. What a policy did is never told as yours.
7. **Always legible.** You can see what it is doing, why it stopped, what it cost and how to go back.
8. **Done means measured, not merged.** The loop goes on after the merge, because that is where you find out whether it mattered.
9. **Small enough for any model.** Short instructions and few calls, so that a model on your own computer can do a step too.

[The philosophy](docs/philosophy.md) explains where each one comes from.

## What it works with

| | |
| --- | --- |
| **Clients** | Claude Code and Codex, and OpenCode (*experimental*), with the same skills |
| **Models** | Any that your client can use, also on your own hardware. Each step can have its own |
| **Your project** | Any language. It needs a command that ends well when a change is right |
| **Code hosts** | GitHub and GitLab. The factory needs GitHub for now |
| **Your services** | Tasks, numbers, errors, flags and messages, through a command, an API or a tool of your client. [Recipes](docs/extending/recipe.md) connect the usual ones, and you start without any |
| **Your computer** | macOS and Linux |

## Documentation

| I want to… | Start here | Then read |
| --- | --- | --- |
| Make my first change | [Getting started](docs/getting-started.md) | [Your first change](docs/stories/first-change.md), step by step |
| Understand the idea | [Philosophy](docs/philosophy.md) | [Concepts](docs/concepts.md) |
| See every phase in one change | [A change through the full flow](docs/stories/full-flow.md) | [Check acceptance criteria](docs/steps/qa.md) |
| Know one step well | [The steps](docs/README.md#the-steps) | [Skills](docs/reference/skills.md) |
| See all my work in one page | [See all your work in a page](docs/guides/view.md) | [Follow the work](docs/guides/follow-the-work.md) |
| Look up a command or a setting | [Commands](docs/reference/commands.md) | [Settings](docs/reference/settings.md) |
| Give it a night of work | [A first night of the factory](docs/stories/first-night.md) | [Give a policy and try it first](docs/guides/policy.md) |
| Connect the tools of my team | [Write a recipe](docs/extending/recipe.md) | [Connect a tracker](docs/extending/tracker.md) |

[The documentation](docs/README.md) begins there. Plans and decisions are in the [issues](https://github.com/dreamingechoes/wholeloop/issues), and [CONTRIBUTING.md](CONTRIBUTING.md) goes from a clone to a pull request. We treat each other as the [code of conduct](CODE_OF_CONDUCT.md) says. For a security problem, [write to us in private](SECURITY.md). The license is [MIT](LICENSE).
