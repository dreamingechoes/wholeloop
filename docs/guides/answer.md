<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Answer what it asks**

# Answer what it asks

> **In short.** A run that needs you keeps its work and waits. You answer with one command, whenever you can, and it
> goes on. You can also say beforehand what happens with a question when nobody is there.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [See what it asks](#see-what-it-asks)
- [Answer](#answer)
- [Choose the right answer](#choose-the-right-answer)
- [Let the model settle a question](#let-the-model-settle-a-question)
- [Say what a task without criteria needs](#say-what-a-task-without-criteria-needs)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You started something [in a terminal](run-alone.md) or [as a factory](factory.md), and `wl status` says that it waits
for you. In your client it asks you in the conversation, and you do not need this page.

There is no hurry. A run that waits keeps its folder and its conversation, and gives its place to the next task.

## See what it asks

```text
$ wl status invoices-show-month-as-number
Waiting for your answer or decision
  invoices-show-month-as-number  planning  Should the month have its whole name? Next:
                                           wl answer invoices-show-month-as-number "<answer>" (for
                                           7m, 40s and 640 output tokens in 1 turn)
…
```

`wl status` without a name puts every run that waits first. `wl log <slug>` tells how it got there.

## Answer

```text
$ wl answer invoices-show-month-as-number "Yes, with its whole name"
Recorded your answer to: Should the month have its whole name?
No watch is running. Start one with wl factory --watch to resume it.
```

The factory goes on with it at its next pass, in the same conversation. Without a factory, this does the same and waits
for the result:

```sh
wl run invoices-show-month-as-number --reply "Yes, with its whole name"
```

## Choose the right answer

| It waits for | What to do |
| --- | --- |
| A question | Answer it in your words |
| Your approval of a spec | Read the file that it names. Say yes, or what to change |
| Your approval of a result | Look at the change, then answer `approve`, or say what to change |
| Something that you have to look at | `wl confirm <slug> "<criterion>" --note "<what you saw>"`, with `--not-met` when it is not so |
| A review that did not reach its minimum | [Give it more rounds, accept it or leave it](angles.md#hold-a-build-back-until-it-is-good-enough) |
| A change in its task | `wl answer <slug> "go on"` keeps the work. `wl drop` leaves it, and it is taken again from its new text |
| Its attempts are over | Read the failures with `wl log <slug>`. `wl build start <slug> --limit 5` gives it five in all, and you go on in your client. `wl run <slug>` also counts the attempts of the policy: [give it again](policy.md#see-what-it-did-and-end-it) first, with the same options and `--attempts 5` |
| A client without a sign-in | Open that client and sign in, or renew the variable that [its container](../extending/environments.md) receives. A factory goes on by itself, and without one, `wl run <slug>` |
| Another limit, or a failed setup | Words do not help. Do what the message says, then `wl run <slug>` |

## Let the model settle a question

If you are asked too often, you can say beforehand who settles a question:

```sh
wl policy grant --until draft --points spec,result --review angles --questions model
```

The plan then takes the answer that loses nothing and is the easiest to undo, and writes it down:

```text
- Decided without the person: Will the file be opened in a spreadsheet program? It starts with a byte-order mark, because every program reads it and some need it.
```

The pull request lists those lines, so you can change one before the merge. They are never recorded as your answer. Have
[a minimum for the review of the plan](angles.md#review-a-spec) first, because somebody has to read what the model
decides.

If the review of the build finds something that the plan does not say, the plan is opened again once, corrected,
reviewed and approved, and the build goes on. The second time it stops for you. What the task itself has under
`Open questions` always waits for you, because somebody wrote that it is not decided.

## Say what a task without criteria needs

A policy approves only criteria that somebody wrote. For a task without any:

```sh
wl config set queue-incomplete propose
```

| Value | What happens |
| --- | --- |
| `skip` | The task stays in the queue |
| `ask` | It starts, and stops until you give the criteria. This is the default |
| `propose` | `wl` reads the task and the code, proposes the criteria and asks you |

```text
export-titles  Are these the criteria of “Titles have double spaces in the export”?
    - A title with repeated spaces is exported with one
    - The other columns do not change
    Assumed: a tab counts as a space
    Not clear: should it also change the titles already stored?
    Next: wl answer export-titles "<your answer, and what to change>".
```

`yes` accepts them, anything else corrects them and `no` refuses them. To go on without you, let the policy accept them:

```sh
wl config set plan-minimum 8 --user
wl policy grant --until draft --points spec,result --criteria proposed
```

The review then knows that they are a proposal, and one that the task does not ask for is a finding. The pull request
says who proposed them and who accepted them.

## Situations that you will meet

**You do not know the answer.** Say it: *I do not know, take the safest one and write it down*. It is an answer, and the
plan keeps it as something that was assumed.

**You answered the wrong thing.** If it has not gone on yet, answer again. If it has, let it finish and say what to
change, or `wl drop` it and start again with what you know now.

**Ten runs wait for the same.** Answer one, and look for the cause: a sign-in that expired, or a rule that is missing.
Then write the rule where [every plan reads it](rules-and-templates.md).

**You are not at the computer.** It waits. You can hear that something waits
[on your phone or in a channel](away.md#hear-from-it-without-looking), and answer when you are back.

## Questions

**Does *yes* approve everything that comes later?** No. It answers what was asked, about the text that you were shown.
If that text changes, you are asked again.

**Can I answer from my client?** Yes. Open it in the project and use the step, as in `/wl-build <slug>`. The same
question is there.

| When it says | Do this |
| --- | --- |
| `The factory did not take …, so no watch will resume it.` | Use `wl run <slug> --reply` |
| `… is not waiting for you.` | It went on already. Look with `wl status <slug>` |
| `… stopped for a cause an answer does not resolve: …` | Do what comes after `Next:`, then run it again |
| `Criteria that wl proposes can be accepted only after a review with a minimum, and plans have none here.` | Set `plan-minimum`, then grant it again |
| `The tracker item still has open questions for the person: …` | Answer them with `wl answer`, or take them out of the task |
| `The spec leaves a check to the person that nobody asked for: …` | The model asked you to look at something. Answer the plan with how to prove it |

**Related:** [Know what happened while you were away](away.md) ·
[What counts as your decision](../reference/decisions.md) · [`wl answer`](../reference/commands/answer.md)

<!-- navigation: npm run docs writes it -->

---

[← Let routines propose maintenance](maintenance.md) · [All the pages](../pages.md) · [Know what happened while you were away →](away.md)
