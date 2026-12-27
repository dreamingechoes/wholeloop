# Open a pull request

Propose exactly what passed, with its evidence, and follow it until it is merged.

## Open it

`wl pr <slug>` opens a draft pull request with the spec and the check results. With `--ready` it
opens it ready for review, or marks the build's open draft ready. When there is other work to
report, it points to `wl next`. Set the production origin with `wl config set site <url>`.

`wl pr` runs the approved Success commands that use that origin before the merge. It records and
prints them as `before the change` and adds them under Success in the pull request. A check for the
new behaviour may fail on production at this point. Read the failure output to distinguish that from
a broken check.

With no site, no matching Success commands or `wl pr --no-wait`, the checks are skipped. Run `wl
learn <slug> --rehearse` before merging. It waits for the pull request head's preview deployment,
also while the pull request's checks are still running and no deployment exists yet.

When the checks have finished and none is recorded, it reads once more within 20 seconds, since a
provider records the deployment a moment after its check. It substitutes its origin in the spec's
Success commands, also where a shell variable follows the origin, as in `https://example.com$path`.

It lists commands without the production origin as not rehearsable, and `wl plan approve` lists the
Success lines that will not be rehearsed, and why, before the build starts. Missing configuration or
preview exits with 3, and so does a preview that requires authentication: it answers 401 or 403, or
redirects to another host.

The refusal starts with `Success not rehearsed: <reason>.`, and its next step quotes the line to end
the reply with, before how to give rehearsals access. The refusal is also commented on the pull
request, once per reason and head commit, with the Success lines to check by hand; a later rehearsal
that runs comments its result.

No check result is recorded, but the refusal is: `wl status` shows `Success not rehearsed` with its
reason on the pull request until a rehearsal runs or the change merges, and `wl next`, in any
session, tells the person to check the preview.

`wl pr` says the rehearsal comes next and that its result, whatever it is, goes in the reply. To
rehearse on a protected preview, name the provider's bypass header and the environment variable
holding its secret with `wl config set preview-header "<Header-Name>:<ENV_VAR>"`.

The rehearsal then runs a proxy on the loopback interface that adds the header, and the Success
commands reach the preview through it, so the secret is in no command, output or record. A failed
check exits with 1 and shows its spec line.

Failed Success and acceptance-criterion commands show their last ten output lines, up to 1,000
characters. After approval, revise that line with `wl plan approve <slug>` and rehearse again.
Production checks still run at learn.

## Answers on the pull request

For a wholeloop draft, `wl pr <slug> --status` records the code host's checks and comments since the
last build, tied to the published head. `wl run <slug>` can start a follow-up on the same branch for
a failed check or requested change.

Only the required checks count, or all of them when the repository requires none; the check output
and placed comments are the brief. The original build and its follow-ups share the policy attempt
limit. Follow-up commits list the review comment identifiers.

A question, a comment without a file and line or a changed remote head stops for the person. Posting
replies, resolving comments, requesting another review and merging are the person's decisions.

The person can ask for an independent review of a build with `/wl-review <slug>` in a new
session, before its commit or after it, as under the `spec` approvals level. The reviewer knows
only the spec, the change `wl build finish` wrote next to it and the repository, and reports
located problems the checks cannot see: requirements not really met, changes nobody asked for,
logic copied instead of reused, avoidable cost, and tests that would not catch a regression.

The review is optional (#65). Measured on builds with seeded defects, it found all three, with no
false findings, at about a third to a half of a build's tokens.

After the commit, running `/wl-build <slug>` again reopens the build for a follow-up on its
branch, through the same checks and criteria, and `wl pr` pushes it to the open pull request.

When a pull request conflicts with its base, for example after a sibling slice of the same
initiative merged first, `wl next` says so and prints `wl build start <slug> --update`. It merges
origin's base branch into the build and leaves the merge uncommitted, listing any conflicting files
for the agent to resolve with its editing tool.

`wl check --for` refuses while a conflict marker remains, and `wl build commit` concludes the merge
after a passing check, with the base as its second parent, so `wl pr` pushes it without a
force-push. A follow-up made only to bring the base in does not count against the spec in `wl
lessons`.

## Proposing a branch that you wrote

A branch that was written by hand, or with another tool, can have its pull request without a spec:

```text
$ wl pr start short-links
Branch: short-links, 3 commits over main, at 9b1c7e2.
✓ test  npm test  12.1s
Checks on that commit: PASS.
Not built with wl: no acceptance criteria or approval were recorded.
Description: .wholeloop/work/short-links/pr.md
Next: complete its summary, show it to the person, then run wl pr short-links
```

The checks run on the commit, in a worktree of their own. What you have not committed is neither
checked nor proposed, and `wl` names it. When a check fails, nothing is opened and your branch stays as
it is. `--issue <number>` links the issue, and `--as <slug>` gives the work another name.

`wl pr short-links` pushes the branch and opens a draft with your summary, in the template of the
repository. At its end, one part says which commit was checked, its commits and the review that `wl`
made of it.

An update replaces that part and nothing else, so what you wrote around it stays, also in a pull
request that you opened by hand. After a new commit, run `wl pr start short-links` again: without
its checks, `wl` neither publishes nor updates.

`wl pr short-links --ready`, `wl pr short-links --status` and `wl review run short-links` use the same
name. Once it is merged, `wl release short-links` writes its notes and `wl learn start short-links
"<what it was for>"` measures it. `wl clean` never removes a branch that you wrote.

<!-- navigation: npm run docs writes it -->

---

[← Review a change](review.md) · [All the pages](../README.md) · [Release a change →](release.md)
