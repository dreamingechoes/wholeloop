<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **When nobody will answer**

# When nobody will answer

You will have said beforehand what happens with a question, and with a task that does not say when it is done.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Let the model settle a question](#let-the-model-settle-a-question)
- [Say what a task without criteria needs](#say-what-a-task-without-criteria-needs)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- A [minimum for the review of the spec](angles.md#review-a-spec), because somebody has to read what the model decides.
- Without anything of this page, every question waits for you. That is the safe way.

## Let the model settle a question

```sh
wl policy grant --until draft --points spec,result --review angles --questions model
```

The plan then takes the answer that loses nothing and is the easiest to undo, and writes it in the spec:

```text
- Decided without the person: Will the file be opened in a spreadsheet program? It starts with a byte-order mark, because every program reads it and some need it.
```

The pull request lists those lines, so you can change one before the merge. They are never recorded as your answer.

If the review of the build finds something that the spec does not decide, the plan is opened again once, corrected, reviewed
and approved, and the build goes on. The second time it stops for you.

What the task itself has under `Open questions` always waits for you, because you wrote that it is yours.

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

The review then knows that they are a proposal, and one that the task does not ask for is a finding. The pull request says
who proposed them and who accepted them. `wl` never edits the text of a task.

## What can go wrong

| Message | What to do |
| --- | --- |
| `Criteria that wl proposes can be accepted only after a review with a minimum, and plans have none here.` | Set `plan-minimum`, then grant it again |
| `The tracker item still has open questions for the person: …` | Answer them with `wl answer`, or take them out of the task |
| `The spec leaves a check to the person that nobody asked for: …` | The model asked you to look at something. Answer the plan with how to prove it |

## Next

- [Answer a run](answer.md)

<!-- navigation: npm run docs writes it -->

---

[← Let a change go on alone](run-alone.md) · [All the pages](../pages.md) · [Limit what a turn can reach →](isolation.md)
