# Follow a launch

See the numbers and the new errors of a change between one decision and the next.

## On a board

A checkpoint reads each number once. Between two decisions, the team can follow the launch on a
board in its own analytics tool, with the measures that were approved:

```text
wl learn launch-newsletter --board            # shows the board, and creates nothing
wl learn launch-newsletter --board --create   # creates what the preview showed
```

The board comes from the approved plan and the recorded readings, without a model:

- **A chart for each metric**, with its baseline and its target as lines. A relative target also has
  its number, such as `up 20% (2.52%)`. Guardrails go apart.
- **A label for each baseline**: `measured`, `declared`, `inherited`, or the reason why there is no
  number, such as `not instrumented`.
- **A place for the number of a metric that a person reads**, with who reads it.
- **Marks** for the rollout steps that were applied, and the next one with its condition.
- **The days when somebody decides**, from the checkpoints.

Bind `board.publish` to say how it is created:

| Channel | What `--create` does |
| --- | --- |
| `command` | Runs [your command](../extending/board.md#your-command), which prints the address |
| `tool` | Prints the exact call for a tool of the client, and reads the address from its result |
| `repository-skill` | Writes `board.md` beside the plan, and hands it to that skill |
| `person`, `none` or no binding | Writes `board.md` beside the plan |

In the last two cases, give the address with `wl learn <slug> --board --at <url>`. The record says
whether the address was observed or declared by the person.

`--create` refuses when the plan, a baseline or the destination changed after the preview, and when
you have not answered since. Only you can create a board: a policy or a headless turn cannot. Run
both steps again to update the same board.

The **Before release** list of the pull request has a line for the board. `wl status <slug>` and the
release notes show its address. `wl rollout` and `wl learn` also say when it is behind, because a
step was applied, a baseline was read or the plan changed. `wl` never updates it by itself.

An initiative has one board for all its slices, or one for each [scope](../concepts.md#scope). A plan without a
Measurement plan has none. The board names the integration point that reads each metric, and never
the command behind it.

## Seeing new errors

A metric answers a question that somebody asked before the release. An error tracker sees what
nobody thought of. Bind it to see the new errors before each decision:

```text
New errors since 2027-01-11 (observed), with their text quoted from the tracker:
  E-412  "TypeError: price is undefined"         38 times, 12 people  cart/total.js *
  E-415  "Timeout reading the delivery options"  3 times, 3 people    delivery/options.js
* This change touched that file. It is a hint, and not the cause.
Seen before: 6 errors, not shown.
```

An error is new when it was first seen after the change reached people: from the first step with any
exposure, or from the merge when there is no rollout. The list has the ten most frequent. It appears in
`wl rollout` and `wl learn`, and `wl learn <slug> --errors` shows it at any moment with the address of
each error.

- **They inform, and do not block.** You decide whether to widen. Write a guardrail for a limit that
  must hold.
- **A decision keeps what you saw.** If another error appears after your answer, `wl` names it and
  asks again. An error that only grows does not, and going back to 0% never waits.
- **`wl learn <slug> --error <id> --known --note "<why>"`** takes an error off the list when it is not
  from this change. The record keeps your reason.
- **`wl plan start <fix> --type fix --after <slug> --error <id>`** starts a fix with the error in view,
  also in the middle of a rollout. Its spec has to name the change and the error, and `wl status` shows
  each change next to the other.

Bind `errors.read` to say where they come from:

| Channel | What happens |
| --- | --- |
| `command` | Runs [your command](../extending/errors-and-signals.md#read-new-errors), which prints the errors as JSON |
| `tool` | Prints the exact call for a tool of the client, and reads the list from its result |
| `person` | Reminds you to look at the place that you named |
| `none` or no binding | Nothing |

When the tracker does not answer, or its answer cannot be read, `wl` says so and the decision goes on.
Anybody who uses your product can write the text of an error. So `wl` keeps one plain line of it,
records nothing else that the tracker sends, and only you can start a fix from it: a policy or a
headless turn cannot.

<!-- navigation: npm run docs writes it -->

---

[← Send the proof of a change](proof.md) · [All the pages](../README.md) · [Know what a step costs →](costs.md)
