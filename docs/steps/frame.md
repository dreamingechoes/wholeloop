# Frame a problem

Decide whether a problem is worth solving, before anybody plans how.

## Framing a problem

Before planning a solution, `/wl-frame <problem>` helps decide whether a problem is worth solving.

`wl frame start <slug> "<problem>"` starts `problem.md` with five sections: `## Problem` (what is
wrong, for whom), `## Owner` (who decides, who feels it), `## Evidence` (one item per finding, each
saying where it comes from after `Source:`), `## Unknowns`, and `## Success measure` (how anyone
will tell after release that it is solved). The agent writes it from the evidence you point to, and
you decide:

```
wl frame decide <slug> go|hold|drop --note "<why>"
```

`wl frame decide` refuses a frame with a missing section or an evidence item without its source,
listing each. A problem on hold stays in `wl status` as `on hold`, with its note, until you decide
again; one dropped stays as `dropped`.

After `go`, with `chain` on, the agent plans it in the same turn and stops at the plan's approval;
with `chain` off, `wl next` points to the plan.

So from a question to an approved plan, the loop stops only where you decide: what follows a brief,
whether to go ahead with a frame, and whether to approve the plan.

To plan it, `wl plan start <slug> --from <problem> "<idea>"`, for a change or with `--type
initiative`, prints the problem, its evidence and unknowns, and its success measure. A change starts
its Success section from the measure, and an initiative starts its measurement plan from it. It
refuses a problem not decided go.

`wl status` shows `(from <problem>)` on the plan and `planned as <slug>` on the problem. Once every
plan is merged or dropped, with at least one merged, the problem shows as `done`. A frame is its own
run: `wl build`, `wl pr` and `wl learn` refuse it, and `wl cost` reports framing as a step of its
own. `/wl-frame` follows [the guide of its
model](../guides/models.md#choose-the-guide-that-each-model-reads).

## Hear the other side before deciding

The conversation that gathered the evidence has usually chosen a side already. Before you decide, another reader can write
the best case against one option, from the same evidence:

```text
$ wl learn launch-newsletter --against keep
The case against keeping it:
- signup-rate went up 20%, and its target was 30%. (observed)
- The rise came in the first three days. The last ten are at the earlier level. (observed)
Also missing:
- unsubscriptions (guardrail) has no reading at D+7, from 2027-01-10 to 2027-01-17. Its target is at most 5.
What would settle it: read unsubscriptions, or wait for D+30 on 2027-02-09.
```

- **It works for both decisions:** `wl frame decide <slug> --against go|hold|drop`, and
  `wl learn <slug> --against keep|iterate|remove`.
- **It argues with what is recorded.** The reader gets the frame, or the plan and what was read since the release, and never
  the conversation. A point that does not name its evidence is left out, and the label after each one comes from the record.
- **What nobody read counts too.** `wl` lists what the plan promised and is missing, also when the reader passes over it.
- **It is advice.** It has no score and holds nothing back. When its reader fails, `wl` says so and you decide without it.
  The log shows that you had read it.

`wl config set decision-against on --user` makes the skills ask for it once before each of these decisions. `against-client`
and `against-model` choose who writes it. Unset uses `review-client` and `review-model`.

<!-- navigation: npm run docs writes it -->

---

[← Research a question](research.md) · [All the pages](../README.md) · [Plan a change →](plan.md)
