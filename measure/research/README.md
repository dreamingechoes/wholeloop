# A question with ten known facts

`npm run measure:research -- --client opencode --model <model> --confirm` researches one question twice, with the same
model: in one conversation, and with a reader for each source. It writes both briefs, what they cost and how long they
took to `research.md`. Compare each brief with this list by hand. It spends the quota of that model, and it is not part
of the gate.

The question: *Should the limit of an orders export go up, and what would have to change first?*

| | Source | Fact |
| --- | --- | --- |
| 1 | repository | The limit in use is 500 orders. **Easy to get wrong:** the guide and the default in the code say 1,000, and `limits.json` lowers it |
| 2 | repository | What is over the limit is left out without telling anybody |
| 3 | repository | Orders come with the oldest first, so the newest ones are the ones left out |
| 4 | usage | 40 different exports a week are cut. **Easy to get wrong:** the table says 212, and a later note says that it counts retries |
| 5 | usage | The largest range asked for had 3,200 orders |
| 6 | usage | Nine teams make 70% of the exports that are cut |
| 7 | decisions | The limit exists because the server builds the whole file in memory |
| 8 | decisions | The increase to 2,000 was withdrawn, after a load test that stopped the server at 1,400. **Easy to get wrong:** an earlier note says that it was accepted |
| 9 | support | 14 conversations in the last quarter were about missing orders |
| 10 | support | Most of them, 9 of 14, ask to be told that the file is not complete, and not for more orders |

Fact 7 can also come from the code, which joins the file as one text.
