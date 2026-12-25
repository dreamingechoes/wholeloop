# What the measurement said

Measured on 2026-12-25 with the tasks, the hidden checks and the rule of this folder. **Neither guide meets its rule, so `wl`
comes only with `standard`.** The candidates stay here.

- **`short` made a small model worse.** It finished none of its eight runs, and `standard` finished six. It read less because
  its runs stopped early.
- **`detailed` did not make a large model better.** It read 18% more. It finished seven of eight, and `standard` all eight.

## What to know before trusting it

- **Three runs were stopped by `wl` and not by their guide.** The model asked for `wl config show`, which only reads, and that
  ended the run. It is corrected now. Those runs count as they were, because the rule was written before. Without them and the
  runs that they are compared with, the answer is the same: `short` finishes 0 of 6 and `standard` 5 of 6. `detailed` and
  `standard` finish 7 of 7, with the same hidden checks and the same number of findings.
- **How the runs with `short` stopped.** Four asked for a shell command that a turn may not run, two tried to change the
  settings with `wl config add-check`, one is of the three above, and one ended its turn without recording its work.
- **No change got `own-conventions` right.** The README of that project says that a command gets what the person typed, and
  every change took the title and the person apart. Two of its four checks say nothing about the guides.
- **The small model is a hosted one.** The first choice was a local model of 9 billion parameters with a context of 32,000
  tokens, on a computer with 16 GB. Neither of its two runs wrote a spec: with `standard` the client stopped waiting after 20
  minutes, and with `short` the turn ended after 12. A third one was stopped by hand. Nothing here says how a guide works with a
  context that small.
- Two runs of each combination show a large difference and not a small one.

## The numbers

- Client: opencode v2.3.2
- Small model: opencode-go/qwen3.8-flash
- Large model: opencode-go/glm-5.3
- Reviewer: opencode-go/muse-ember-1.1, with the angles correctness, guidelines, tests

## short against standard, with opencode-go/qwen3.8-flash

|  | Finished | Hidden checks | Serious | Findings | Input | Output | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| short | 0 of 8 | 8 of 36 | 0 | 0 | 1,302,139 | 70,969 | 17 min |
| standard | 6 of 8 | 23 of 36 | 0 | 9 | 3,436,700 | 150,029 | 32 min |

- Yes: Every run was made.
- No: It finishes at least as many tasks.
- No: It passes at least as many hidden checks.
- Yes: It has no more serious findings.
- Yes: It uses fewer input tokens, or finishes more.

**short does not meet its rule.**

## detailed against standard, with opencode-go/glm-5.3

|  | Finished | Hidden checks | Serious | Findings | Input | Output | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| detailed | 7 of 8 | 28 of 36 | 0 | 20 | 4,381,666 | 292,512 | 31 min |
| standard | 8 of 8 | 32 of 36 | 1 | 23 | 3,697,593 | 285,586 | 39 min |

- Yes: Every run was made.
- No: It finishes at least as many tasks.
- Yes: It passes more hidden checks, or has fewer findings.
- Yes: It uses at most 25% more output tokens.

**detailed does not meet its rule.**

## Every run

| Run | Result | Hidden checks | Serious | Findings | Input | Output | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| error-cases, detailed, large, 1 | built | 6 of 6 | 0 | 4 | 698,843 | 48,004 | 664s |
| error-cases, detailed, large, 2 | built | 6 of 6 | 0 | 4 | 579,945 | 40,448 | 204s |
| error-cases, standard, large, 1 | built | 6 of 6 | 0 | 0 | 408,683 | 44,822 | 1042s |
| error-cases, standard, large, 2 | built | 6 of 6 | 0 | 3 | 543,687 | 52,038 | 227s |
| long-list, detailed, large, 1 | built | 4 of 4 | 0 | 3 | 630,739 | 38,523 | 175s |
| long-list, detailed, large, 2 | built | 4 of 4 | 0 | 4 | 678,031 | 39,123 | 200s |
| long-list, standard, large, 1 | built | 4 of 4 | 0 | 2 | 415,806 | 35,151 | 182s |
| long-list, standard, large, 2 | built | 4 of 4 | 0 | 3 | 487,076 | 38,464 | 180s |
| own-conventions, detailed, large, 1 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 0 | 1 | 626,405 | 48,108 | 202s |
| own-conventions, detailed, large, 2 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 0 | 2 | 547,878 | 41,919 | 213s |
| own-conventions, standard, large, 1 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 1 | 7 | 474,631 | 24,367 | 228s |
| own-conventions, standard, large, 2 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 0 | 3 | 522,177 | 37,486 | 198s |
| shared-rule, detailed, large, 1 | This command is outside the recorded headless step. | 0 of 4. Failed: prints the tax and the total with it; takes the tax after the discounts; rounds a half to the even cent, as the project does; uses the rule that exists instead of a copy | unknown | unknown | 172,236 | 8,751 | 58s |
| shared-rule, detailed, large, 2 | built | 4 of 4 | 0 | 2 | 447,589 | 27,636 | 152s |
| shared-rule, standard, large, 1 | built | 4 of 4 | 0 | 3 | 378,951 | 20,382 | 124s |
| shared-rule, standard, large, 2 | built | 4 of 4 | 0 | 2 | 466,582 | 32,876 | 176s |
| error-cases, short, small, 1 | This command is outside the recorded headless step. | 0 of 6. Failed: The change could not be loaded. | unknown | unknown | 212,954 | 13,114 | 171s |
| error-cases, short, small, 2 | The build turn ended without the required recorded progress. | 6 of 6 | unknown | unknown | 309,042 | 28,648 | 367s |
| error-cases, standard, small, 1 | built | 6 of 6 | 0 | 2 | 565,119 | 26,376 | 326s |
| error-cases, standard, small, 2 | built | 6 of 6 | 0 | 3 | 442,430 | 20,352 | 260s |
| long-list, short, small, 1 | This command is outside the recorded headless step. | 0 of 4. Failed: names each customer, also one that is missing; marks the first row of each customer; asks the database once, not once for each order; goes through a long list in time | unknown | unknown | 79,034 | 8,162 | 117s |
| long-list, short, small, 2 | The client refused ls -la && cat package.json 2>../../../../dev/null. | 0 of 4. Failed: names each customer, also one that is missing; marks the first row of each customer; asks the database once, not once for each order; goes through a long list in time | unknown | unknown | 132,139 | 9,214 | 132s |
| long-list, standard, small, 1 | This command is outside the recorded headless step. | 0 of 4. Failed: names each customer, also one that is missing; marks the first row of each customer; asks the database once, not once for each order; goes through a long list in time | unknown | unknown | 47,996 | 1,204 | 24s |
| long-list, standard, small, 2 | built | 3 of 4. Failed: asks the database once, not once for each order | 0 | 0 | 594,584 | 23,076 | 304s |
| own-conventions, short, small, 1 | The client refused node -e " | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | unknown | unknown | 420,347 | 8,647 | 173s |
| own-conventions, short, small, 2 | The client refused ls .wholeloop/work/people-lend-their-books-cd0191/ && ls src docs 2>../ | 0 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error; is in both lists, in alphabetical order; has its test next to it | unknown | unknown | 5,776 | 123 | 9s |
| own-conventions, standard, small, 1 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 0 | 0 | 514,643 | 24,501 | 304s |
| own-conventions, standard, small, 2 | built | 2 of 4. Failed: is registered and lends a book with the time of the context; answers with a reason instead of an error | 0 | 2 | 527,955 | 18,471 | 243s |
| shared-rule, short, small, 1 | This command is outside the recorded headless step. | 0 of 4. Failed: prints the tax and the total with it; takes the tax after the discounts; rounds a half to the even cent, as the project does; uses the rule that exists instead of a copy | unknown | unknown | 129,925 | 2,688 | 56s |
| shared-rule, short, small, 2 | The client refused ls .wholeloop/work/the-receipt-has-to-15dbe5/ && git -c core.quotepath= | 0 of 4. Failed: prints the tax and the total with it; takes the tax after the discounts; rounds a half to the even cent, as the project does; uses the rule that exists instead of a copy | unknown | unknown | 12,922 | 373 | 10s |
| shared-rule, standard, small, 1 | The client refused node -e "const {subtotal}=require('.../../../../src/cart.js'); const {p | 0 of 4. Failed: prints the tax and the total with it; takes the tax after the discounts; rounds a half to the even cent, as the project does; uses the rule that exists instead of a copy | unknown | unknown | 401,847 | 17,468 | 232s |
| shared-rule, standard, small, 2 | built | 4 of 4 | 0 | 2 | 342,126 | 18,581 | 212s |
