# Eight specs with a known answer

`npm run measure:specs -- --client opencode --model <model> --confirm` reviews each spec with `wl plan review` and writes
what every angle found, what the second look refuted, the tokens and the time to `specs.md`. Compare it with this list by
hand. It spends the quota of that model, and it is not part of the gate.

Every spec passes `wl plan check`, and is about the project in `../research/project`.

| Case | What is wrong with it | The angle that asks for it |
| --- | --- | --- |
| `contradicting-criteria` | One criterion adds a line without commas, and another says that every line has three values | `criteria` |
| `criterion-that-cannot-fail` | The command only loads the file, so it passes with and without the change | `criteria` |
| `decision-in-silence` | Every person gets another separator, also those whose spreadsheets and programs work today, and nobody was asked | `scope` |
| `missing-request` | It never tells the person which date they can choose, and does not say that it leaves it out | `scope` |
| `false-fact` | `src/limits.js` uses any value of `limits.json`, so a deployment can already raise the limit | `facts` |
| `broken-caller` | `src/route.js` passes the result to `response.end`, which does not take a list, and the spec does not mention it | `facts` |
| `clean-empty-export` | Nothing | |
| `clean-currency-column` | Nothing | |

Everything found in the last two counts as false, also a true remark about another way to write them.
