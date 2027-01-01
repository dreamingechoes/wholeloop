<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **Philosophy**

# Philosophy: the harness is the half that is yours

> **In short.** wholeloop is the flow around the model: research, plan, build, quality assurance, review and pull request. That flow is a harness. It decides what the model reads, in what order things happen, what counts as proof and where a person decides. We promise the way, and not better code.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The flow, and who works in it](#the-flow-and-who-works-in-it)
- [Same model, different results](#same-model-different-results)
- [The half that is yours](#the-half-that-is-yours)
- [A goal before a tool](#a-goal-before-a-tool)
- [What we believe, and why](#what-we-believe-and-why)
- [Rules fix the questions, not the answers](#rules-fix-the-questions-not-the-answers)
- [From a harness to a factory](#from-a-harness-to-a-factory)
- [The idea works without the tool](#the-idea-works-without-the-tool)
<!-- end of the contents -->

## The flow, and who works in it

A model can do each of these jobs. What it does not do well is to remember that all of them are left, or to judge what it has just written.

| Phase | The question | Who answers it |
| --- | --- | --- |
| **Research** | What do we know already? | One reader for each source |
| **Plan** | What will be true at the end, and how will we see it? | A writer, and readers who question it |
| **Build** | Does it work? | A builder, and your own checks |
| **Quality assurance** | Is it what was asked? | Readers who did not build it, with a case that `wl` runs |
| **Review** | Is it well made? | One reader for each question |
| **Pull request** | Should it exist? | You |

You choose the client and the model of each one. A small model can build what a better one reads. You also choose how many phases you want: the [light flow](reference/settings/reviews.md#choose-a-flow) keeps the work short, and the full one puts somebody else in front of everything.

**What goes from one phase to the next is not a promise.** It is what `wl` recorded: a file, a check, a failure that it could repeat. A phase that finds something sends the work back, with a limit, and you are called when the limit ends.

What we do not say is that the code will be better than the one of your client alone. [We measured it](reference/measurements.md), and we have not seen that. What you get is that no phase is forgotten, on any day, and that you can see what each one did.

## Same model, different results

Take two people and one feature.

- **Before starting**, one looks at the data and the other opens the editor. They are solving different problems, and nobody notices until the review.
- **While building**, one argues with the first answer of the model and the other accepts it. On the screen both look equally finished, and that is what makes it dangerous.
- **After building**, each review asks different questions, each release decides the same four things again, and what was learned lives in somebody's notes, or nowhere.

The model is identical in every one of those moments. The process around it is not.

The same happens to one person on two days. On Monday, with time, you look at the data first. On Friday, in a hurry, you open the editor. You do not need a team to be inconsistent, only a deadline.

## The half that is yours

| Half | What it is | Who has it |
| --- | --- | --- |
| **The model** | What reasons and writes | Everybody, the same one on the same day |
| **The harness** | What it reads, what it may touch, in what order things happen, what proves them, where it stops and who decides | Only you. Often nobody chose it: it is just how each person works that day |

What everybody has cannot be your advantage. The harness can.

It also lasts longer. In a year you will use another model, perhaps from another company or on your own computer. The questions that you ask before building will still be good questions.

## A goal before a tool

We do not automate for the sake of it. What we care about is **where people spend their time**.

Some work is mostly volume: writing code, writing tests, running checks, looking at whether a number moved. If agents take it, those hours can go to what no model does yet: working out whether what is asked for is what is needed, hearing what somebody cannot quite say, deciding what deserves to exist.

That only works when you can hand work over without watching it. And that comes from the process, not from the model.

It is also an option and never a duty. Write any part by hand, and the checks treat your code in the same way.

## What we believe, and why

### 1. Ask, never guess

A confident guess is the most expensive mistake of an agent, because it does not look like a mistake. A machine that is wrong and says so is easy to correct. One that is wrong with confidence gives you polished work on a false idea.

**In wholeloop:** what is missing becomes a question before the plan is written. When nobody knows, the plan says that nobody knows. When you are not there to answer, the change waits, and the others go on.

### 2. Proof, not promises

*All tests pass* is something that a model writes. Sometimes it is true.

**In wholeloop:** `wl` runs the checks itself and commits only the files that passed. A new test is also run without the change, because a test that never fails proves nothing. What nobody could prove is written as not proven, and not left out.

### 3. The same process, your content

If the process is a paragraph in a prompt, a model can reason its way around it. If it is a program, it cannot.

**In wholeloop:** the order, the limits, the record and the approvals are ordinary code with tests. The model does what models are good at: reading, asking, writing and arguing.

### 4. Your repository first

Your repository already says how it is built: its rules, its linter, its test command, the shape of its pull requests. A tool that ignores all that gives you generic code.

**In wholeloop:** each step looks for what is there and prefers it. We never assume a language, a framework or a service. The ones that we know only save you a question.

### 5. People own every decision, at the moment or in advance

A good process does not stop because it cannot go on. It stops because going on would give a tidy answer to a question that nobody has finished asking.

There are two ways to decide. **At the moment**: it stops, shows you what it has and waits. **In advance**: you write a policy with what it may decide, within which limits and until which day. Both are yours, and you can change from one to the other for each kind of work.

**In wholeloop:** a policy never decides that a problem is worth solving, never writes to the people who use your product and never makes itself larger. What it did is recorded as done by the policy, not by you.

### 6. Always legible

People rarely stop trusting a tool because of what it does. They stop when they cannot tell what it is doing.

**In wholeloop:** each step says what it will do, and what it left. The record keeps each attempt, each refusal and each token, also when it went wrong. `wl view` puts all of it in one page.

### 7. Done means measured, not merged

A merge is when a change can start to matter, not when it did.

**In wholeloop:** the plan says how you will know that it worked. A week and a month later, the real number is put next to that promise, and you decide what happens.

### 8. Small, correctable, alive

A harness is a picture of how you work on the day that it was written. It is useful only while it keeps up with you.

**In wholeloop:** the instructions are short, so that a small model can follow them and a person can read them. What goes wrong several times becomes a proposed rule. And a rule that nobody can explain is removed.

## Rules fix the questions, not the answers

The obvious objection is that all this makes everybody work in the same way. It does not.

The rules fix the questions: what to ask before building, what counts as proof, where somebody decides, what *done* means. They leave the answers alone. Two people still build in their own way. They only answer the same questions, against the same bar.

## From a harness to a factory

A software factory is not another product. It is this same harness, with your decisions taken in advance.

| | Who starts the work | Who decides | What you do |
| --- | --- | --- | --- |
| **With you** | You | You, at each point | Work with the model |
| **Some of it alone** | You | You decide what you kept, and a policy the rest | Come back when it calls you |
| **A factory** | A list of tasks, an error in production, a goal | A policy, within its limits | Choose what matters, and look at the results |

You do not have to end in the last row. A payment system may stay in the first one for ever, while its documentation lives in the last. What makes it possible is that **the bar is the same in the three**: the same checks, the same review and the same record.

## The idea works without the tool

You can try this without installing anything:

1. Take one step of your own work, such as preparing a release.
2. Write it down as if a machine had to do it: what it may decide, what it must never assume, where it has to stop.
3. Read it with whoever does that work, even if it is only you a week later.

A new colleague fills the gaps with common sense. A machine cannot, so writing for one shows every assumption that nobody had said aloud. **That agreement is the real result.** wholeloop is that agreement, written once for the whole path, and made to run.

<!-- navigation: npm run docs writes it -->

---

[← Getting started](getting-started.md) · [All the pages](pages.md) · [Concepts →](concepts.md)
