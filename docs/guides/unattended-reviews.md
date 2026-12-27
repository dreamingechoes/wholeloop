# Review with nobody there

Have a plan and a build corrected until they are good enough, before anybody looks.

## Review the build with another model

The checks prove what they test. Before the pull request opens, a second model can read the committed
change against the approved spec and the answers you gave during the run, and look for what the
checks miss: inputs that no test tries, changes nobody asked for, copied logic, avoidable cost. It is
off by default:

```sh
wl config set run-review on --user
wl config set review-model example/other --user
```

`review-client` and `review-model` are chosen in the same order as those of the other steps. Without
them the review uses `run-client` and `run-model`, so `wl config show` says when the same model
builds and reviews. The review runs in its own conversation. It cannot edit files, run checks,
commit or publish, and the commit does not change.

1. With no findings, the run goes on to its draft.
2. With findings, the build gets one follow-up. For each finding it changes the code, or answers why
   the code stays with `wl build answer <slug> <finding> "<reason>"`. A change is checked and
   committed like any other.
3. A second and last review reads only what changed since the first one, with the earlier findings and
   the answers. The draft then opens, and what is still open is listed in the reports of `wl run` and
   the factory.

The follow-up counts as an attempt. When the policy leaves none, the findings stay open and the draft
opens with them listed.

This single review is advice. A clear one is never your approval: it does not authorize the result, `ready`
or an integration, and it does not replace `wl policy review`. Its findings are not posted anywhere.

When a review cannot finish, the run stops with its commit in place. `wl run <slug>` repeats only the
review. To go on without one, run `wl config set run-review off` and then `wl run <slug>`. This also
turns it on or off for work in progress, while the client and model stay as they were at the start.

A review costs at least one more turn per build, and up to three more when it finds something: the
follow-up and the second review. Those tokens and seconds count towards the policy. The reports and
`wl cost` show the reviews apart from the build, also when both use the same model.

## Review the build from several angles

`angles` replaces the single reviewer with [one for each question](../steps/review.md#review-from-several-angles), at the same
time, and a second look at what they find:

```sh
wl config set run-review angles --user
```

The steps above stay the same: what survives the second look goes back to the build once, the angles
that found it look again, and the draft opens with a score for each angle and what is still open. It
is still advice, and it needs nobody at the keyboard.

Every turn counts towards the policy, and none starts once the policy has nothing left. When an
angle gives no answer, the run stops with its commit in place, and `wl run <slug>` asks only that
one.

With four angles, a build without findings costs four turns, and up to four more for the second look. For small changes
`on` can be enough: [a measurement](../steps/review.md#review-from-several-angles) found the same defects with both.

## Hold an unattended build back

With [a minimum for the review](../steps/review.md#hold-a-build-back-until-its-review-is-good-enough), a run corrects its own work
until it is good enough, with nobody at the keyboard:

```sh
wl config set review-minimum 10 --user
```

1. The build ends its turn once the checks pass, and `wl` starts the reviewers. Nothing is committed yet.
2. When an angle is below the minimum, the build goes on in the conversation that it had. It corrects each finding or
   answers it, the checks run again, and so does the review.
3. When every angle reaches the minimum, the run commits, opens the pull request and goes on to the endpoint of its
   policy. With `spec-and-result`, it waits for your approval first.

This review comes before the commit and takes the place of `run-review`, which does nothing in a build with a minimum. Each
correction is an attempt of the policy, and every turn counts towards its tokens and time. `wl policy grant` says so when
the attempts are fewer than the rounds.

A build that does not get there is parked with its open findings. `notify.person` tells you once,
and the factory goes on with the next item. It takes the build up again after you give it more
rounds or accept what is open.

`wl answer` cannot do that, because words alone do not say which of them you mean. A finding that
needs a file outside the paths of your policy ends there too, because the build can only answer it.
When an angle gives no answer, no round is used, and `wl run <slug>` asks only that one.

A model or a policy can never accept what is open or lower the minimum.

## Review the spec before the build

The build does exactly what its spec says, so a mistake there reaches the pull request. With
[a minimum for the spec](../steps/plan.md#review-a-spec-before-you-approve-it), a run also corrects its plan before anybody
approves it:

```sh
wl config set plan-minimum 10 --user
```

The plan ends its turn once `wl plan check` passes, `wl` starts the readers, and the plan corrects what they found in the
conversation that it had. A policy that covers the spec then approves it, under the same conditions as without a review.

A question that only you can answer stops the run at once, with the question in its notification. `wl answer` puts your
words in the text, and the review reads it again before anything is approved. A spec that uses its `plan-rounds` is
parked, and the factory goes on with the next item.

<!-- navigation: npm run docs writes it -->

---

[← Let a change go on alone](run-alone.md) · [All the pages](../README.md) · [When nobody will answer →](questions.md)
