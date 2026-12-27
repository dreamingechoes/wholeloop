# Release a change

Record the merge, write its notes and give the change to more people step by step.

## Record the merge

After the person merges the pull request, `wl release <slug>` records the merge and writes release
notes from what `wl` recorded. Criteria `wl` could not verify appear as confirmed when the reviewer
ticked their box in the pull request, and as not confirmed, with a warning, when nobody did.

Scripts kept with the spec are named by what they are, since the work folder is not committed, and
criteria verified by one run of the same command are listed one per line under it.

It also says what the repository needs before the next change, with the exact commands: leaving the
merged branch, pulling the default branch, cleaning up the local build with `wl clean <slug>`, and
removing the branch from origin. When the local branch has commits beyond the merge, release names
them.

Release records the merge and leaves the cleanup for you to request. When the pull request was
closed without being merged, it records that instead and exits with 1, so `wl next` and `wl status`
stop waiting for it; a later merge is still recorded. Release reports deployment from the merge
commit's statuses and checks.

## Releasing in steps

An approved Rollout section names its flag and the ordered exposure steps. Entry and exit
criteria and rollback rules can refer to a measurement with `checked by metric "<name>"
<target>`. Use `always` for an unconditional criterion and `none` when there is no rollback
trigger. Qualitative criteria are checked by the person. An entry such as `10% exit met`
follows from the recorded 10% step. Widening names each blocking part and its next command.

An approved Launch section names its audiences and channels. Add a `Message` column to supply
the first drafts. `wl build finish` writes `launch.md` beside the spec. The pull request
carries the drafts and a **Before release** checklist covering first exposure, messages and
manual Success checks. The reviewer can edit them there. `wl release` reads the merged text
and reports unchecked boxes.

```sh
wl config bind flag.checkout command "bin/read-exposure checkout" --change "Set {flag} to {percent}% in the flag dashboard"
wl rollout <slug>
wl rollout <slug> --decision widen --note "<why>"
wl rollout <slug> --applied
```

A flag reader returns a percentage, with an optional percent sign. A client-tool reader uses the
same options as a metric. The change template is printed for the person, who applies it and sends
the drafts. Widening requires the planned entry and exit criteria and guardrails to be met.

`hold` records the person's reason, and `rollback` prepares exposure of 0%. A step advances when
`--applied` reads the prepared exposure back. If the person reads the flag, add `--exposure
<percent>` to give the value. If the read-back differs from the last recorded step, `wl rollout`
reports the difference first.

With the person's decision, `--decision adopt --note` records an approved exposure that is already
applied, or `--decision restore --note` prepares the change back to the recorded exposure.

One reply can give several checks, readings and a decision. Record the checks and readings first,
then the decision in the same turn. The record identifies the reply that supplied an input. A read
of the same exposure, criteria and next step keeps the person's decision. Changes due to inputs from
that reply keep the decision valid.

When another value changes, `wl rollout` names the change and asks for a fresh answer. The event and
`wl status --json` retain a fingerprint of the state used for the decision.

When a merged initiative slice has a Success command reading an unbound flag, `wl rollout`
prints a `wl config bind` command with that reader and a change template. If the person prefers
to report exposure, record their decline with `--decline-binding --note "<why>"`.

Record a delivered draft with `wl rollout <slug> --sent <audience> --note "<where and when>"`. A
binding such as `wl config bind comms.readers repository-skill reader-notes` hands preparation to
that repository skill. Read the indicated skill, write its draft to the printed path and run the
printed `wl prepare` command.

The recorded draft carries the skill name and the evidence label **prepared by repository skill**.
Applying a flag change or delivering a message is the person's step. `wl status`, `wl next` and the
release notes show the recorded rollout. Use the initiative slug for a rollout shared by its slices,
after the slices merge.

Learn records the last slice as done and directs the session to rollout. The initiative's checkpoint
is where the person decides whether to keep, iterate or remove.

<!-- navigation: npm run docs writes it -->

---

[← Open a pull request](pull-request.md) · [All the pages](../README.md) · [Learn from a change →](learn.md)
