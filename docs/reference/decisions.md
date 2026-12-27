<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **What counts as your decision**

# What counts as your decision

When `wl` records something as yours, what a policy can decide, and what always stays with a person.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Where you can decide](#where-you-can-decide)
- [What each decision needs](#what-each-decision-needs)
- [What a policy never approves](#what-a-policy-never-approves)
- [Hear the other side first](#hear-the-other-side-first)
<!-- end of the contents -->

## Where you can decide

`wl` records a decision as yours only from a place where you can have made it:

| Where the command runs | What `wl` does |
| --- | --- |
| The session of a client | Reads in its records whether you answered |
| A terminal that no client started | It is yours |
| A client started it, and `wl` finds no session | Refuses |
| There is no terminal to ask in, as in a script or a scheduled task | Refuses |

```text
$ wl policy grant --until merged --points spec,result,ready,merge </dev/null
Nobody could be asked here, so nothing was granted.
Next: run it in your own terminal, or answer in the session of your client.
```

- **An answer counts once for each question.** If the text or a number changed after you answered, `wl` asks again.
- **Where the records cannot be read**, the decision is kept with `heard: unknown`, and `wl status` says so.
- **Taking away needs nobody.** `wl policy revoke` and `wl factory stop` work from anywhere.
- **`wl` can miss a program that starts a model.** Name it with `wl config set agent-programs <name>`, as `ps -o comm`
  shows it. What it starts is never yours.
- **`wl doctor` says it** for the place where you run it.

This is against mistakes and silent guesses. A program with your permissions that wants to pass for you can do it. For one
that you do not trust, use [an environment whose limits hold](../guides/isolation.md).

## What each decision needs

| Decision | You | A [policy](../guides/policy.md) |
| --- | --- | --- |
| Go ahead with a problem | Always yours | Never |
| Approve a spec | Yes | `spec`, when it keeps the criteria of its task word for word |
| Approve a PRD, or publish it | Always yours | Never |
| Accept a result | Yes | `result`, when the checks, the criteria and the review passed on those files |
| Accept what a review left open, or lower a minimum | Always yours | Never |
| Mark a pull request ready | Yes | `ready`, when the checks of the host passed and nobody asked for anything |
| Merge | Yes | `merge`, with [more conditions](factory.md#what-a-merge-needs) |
| Record a release | Yes | `release`, when its deployment ended well |
| Widen a rollout | Yes | `expose`, up to the percentage that you wrote |
| Keep, iterate or remove | Yes | `learn`, when the numbers leave no doubt |
| Say that you looked at something | Always yours | Never |
| Agree a goal | Always yours | Never |
| Send a message to people | Always yours | Never |

A decision of a policy is never recorded as yours. The pull request, `wl status` and `wl policy report` name the policy and
its evidence, and `wl policy override <slug> <point> --note "<why>"` replaces it with yours.

A repository can keep some of them for a person, whatever a policy says:

```sh
wl config set policy-person merge,release --shared
```

## What a policy never approves

- A spec that changed or left out a criterion of its task, or how its task is measured.
- A spec with an open question, or with a check for a person that the task does not ask for.
- A change of the files that [decide whether it passes](evidence.md#when-a-change-alters-its-own-checks), without
  `--check-changes`.
- A file outside its paths, or a change larger than its limit.
- A review that is below the minimum, incomplete or about other files.

In each case the work stops for you and says why.

## Hear the other side first

Whoever gathered the evidence has usually chosen a side. Before you decide, another reader can write the best case against
one option, from the same record:

```text
$ wl learn launch-newsletter --against keep
The case against keeping it:
- signup-rate went up 20%, and its target was 30%. (observed)
- The rise came in the first three days. The last ten are at the earlier level. (observed)
Also missing:
- unsubscriptions (guardrail) has no reading at D+7, from 2027-01-10 to 2027-01-17. Its target is at most 5.
What would settle it: read unsubscriptions, or wait for D+30 on 2027-02-09.
```

It works for `wl frame decide <slug> --against go|hold|drop` and for `wl learn <slug> --against keep|iterate|remove`. The
reader gets the documents and what was measured, and never the conversation. A point that does not name its evidence is left
out. It is advice, without a score, and the record says that you had read it.

`wl config set decision-against on --user` makes the skills ask for it before each of these decisions. `against-client` and
`against-model` choose who writes it.

<!-- navigation: npm run docs writes it -->

---

[← Formats of the documents](documents.md) · [All the pages](../pages.md) · [How a research is checked →](research.md)
