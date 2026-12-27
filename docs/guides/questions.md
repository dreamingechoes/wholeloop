# When nobody will answer

Say beforehand what happens with a question, and with a task that does not say when it is done.

## Let the model settle a question

You can say beforehand that the model settles the questions of a plan, for a queue that has to go on without you:

```sh
wl policy grant --until draft --points spec,result --review angles --questions model
```

A question of the review then goes back to the plan. It takes the answer that loses nothing and is the easiest to undo, and
writes it under Assumptions, where the next review reads it:

```text
- Decided without the person: Will the file be opened in a spreadsheet program? It starts with a byte-order mark, because every program reads it and some need it.
```

The pull request lists these lines under **Decided without the person**, so you can change a choice before you merge. They are
never recorded as your answer. A plan or a build that ends its turn with a question gets one more turn, and stops for you if
it asks again. A script that the client refuses does not stop the run either: see
[what a refusal does](run-alone.md#run-while-away).

The review of a build can also find something that the approved spec does not let anybody correct. The build then says what
the spec has to decide, instead of defending its code:

```sh
wl build answer export-titles 1 --spec "It says that titles are exported as written, and one can run as a formula."
```

With this grant and a [minimum for the
build](../steps/review.md#hold-a-build-back-until-its-review-is-good-enough), the plan is opened
again for that finding. It corrects the spec, keeps the criteria of the task word for word and
writes what it decided. The spec passes its check, its review and its approval once more, and the
build goes on in the same branch.

The pull request says that the spec changed during the build, and why. This happens once for each
build. The second time, in a build whose pull request is already open, and always without the grant,
the run stops and shows you the finding and the reason.

Answer with `wl run <slug> --reply "<answer>"` to stay with the spec, or change it and approve it
yourself.

What the task has under Open questions still waits for you, because you wrote that it is yours to decide. Without
`--questions model` every question waits, and no setting or preset turns it on.

## Tasks without acceptance criteria

A policy approves only criteria that you wrote. For a task without any, `queue-incomplete` says what happens:

```sh
wl config set queue-incomplete propose
```

| Value | What happens |
| --- | --- |
| `skip` | The task stays in the queue, and `wl factory next` names it |
| `ask` | The run starts, and stops until you give the criteria. This is the default |
| `propose` | `wl` reads the task and the code, and proposes the criteria |

A proposal is a question for you, in `wl status` and in your notification:

```text
export-titles  Are these the criteria of “Titles have double spaces in the export”?
    - A title with repeated spaces is exported with one
    - The other columns do not change
    Assumed: a tab counts as a space
    Not clear: should it also change the titles already stored?
    Next: wl answer export-titles "<your answer, and what to change>".
```

- A plain `yes` accepts the criteria as they are, and the spec with what it assumes. When the proposal has a question, your
  words are the answer to it.
- Anything else corrects them, and `wl` shows you the result before it builds.
- `no` refuses them. Then say what to change, or write the criteria in the task and drop the run, so that the task is
  taken again. A dropped task whose text did not change is not proposed twice.

To go on without you, let the policy accept them:

```sh
wl config set plan-minimum 10 --user
wl policy grant --until draft --points spec,result --criteria proposed
```

The grant needs a [minimum for the spec](unattended-reviews.md#review-the-spec-before-the-build) and keeps the angles that you saw. Every angle
has to reach it, and the review knows that the criteria are a proposal: one that the task does not ask for is a finding.
A question still waits for you, unless you also granted `--questions model`.

The front matter of the spec, the pull request, `wl status <slug>` and the report say that `wl` proposed the criteria, and
whether you or a policy accepted them. With `--comment`, the single comment of the task has them too. `wl` never edits
the text of a task, and never adds to the criteria of one that has its own.

<!-- navigation: npm run docs writes it -->

---

[← Review with nobody there](unattended-reviews.md) · [All the pages](../README.md) · [Limit what a turn can reach →](isolation.md)
