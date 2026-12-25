# Two guides, measured

`candidates/` has two guides for planning and building. `short` keeps what changes a decision, and `detailed` adds worked
examples to the standard one. Neither came with `wl` after [the first measurement](results.md), because neither met its rule.

```sh
npm run measure:guides -- --client opencode --small <model> --large <model> --review <model> --confirm --out <directory>
```

Each run takes an idea to a commit in a disposable project, with nobody typing. The same model plans and builds, with
one guide for both steps. The script approves every spec that `wl` accepts, because a review would correct what the
guide let through. There are 32 runs: four tasks, two models, two guides for each one, twice. A run that ended has its
own file in the directory, so a stopped measurement goes on where it was.

## The tasks

| Task | What a careless change does | What its hidden checks look at |
| --- | --- | --- |
| `shared-rule` | Copies a rounding rule that exists in another file | The result, the half that goes to the even cent, and whether the receipt follows a change of the rule |
| `long-list` | Goes through the list once for each item | The result, one query for the whole list, and 200,000 orders in 1.5 seconds |
| `error-cases` | Tests only the good case | The result, and whether its own tests notice when each of three errors is lost |
| `own-conventions` | Ignores how the project works | A reason instead of an error, the clock of the context, both lists in order and the test next to its file |

The model reads `idea.txt` and the project. Nothing tells it that hidden checks exist. Their names are the only thing that the
report shows of them.

A reviewer reads each finished change as a branch, with the angles correctness, guidelines and tests, and is not told
which guide it had. Only what a second look did not refute counts.

## The rule

It was written before the first run. Against `standard`, with the same model:

| Guide | Ships if |
| --- | --- |
| `short` | It finishes at least as many tasks, passes at least as many hidden checks, has no more serious findings, and uses fewer input tokens or finishes more |
| `detailed` | It finishes at least as many tasks, passes more hidden checks or has fewer findings, and uses at most 25% more output tokens |

`rule.ts` applies it. What could not be measured counts as not met. Two runs of each combination show a large difference and
not a small one, so a doubtful result is a no.
