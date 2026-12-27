<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl tour**

# wl tour

See one invented change go from its idea to its result, in a minute.

Take an invented change from its idea to its result, in a folder of its own.

```text
wl tour [--alone] [--keep] [--json]
```

| Option | What it does |
| --- | --- |
| `--alone` | Go on without waiting for you at each step. Without a terminal it is always so. |
| `--keep` | Leave the invented project in its folder. Without it, the folder is removed. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/tour@1`.

```text
$ wl tour --alone
An invented project, in a folder of its own. A script plays the model, and another the code host.
Everything else is the real wl.

1  Spec     Titles keep repeated spaces. 2 criteria, each with its test.
            Nobody was asked. The policy of this tour approved it: policy-4c21d7.
2  Build    The model says: "Done, all tests pass."
            wl ran them: 1 of 2 criteria failed, "Several spaces become one".
            Nothing was committed.
3  Build    Corrected. wl ran them again: 2 of 2 criteria passed.
4  Review   1 problem found: "Nothing says why tabs are kept, so the next change can remove them."
            Corrected. The checks ran again, and wl committed exactly what passed: 9f2c41b.
            Nobody was asked. The policy of this tour approved it: policy-4c21d7.
5  Draft    Its text is ready, with the evidence of its 2 criteria.
6  Result   Merged and released. Seven days later, with an invented number: 3.1% of titles were
            edited by hand. The target was 5% or less.
            Only a person decides whether to keep it, so no policy did.

2.1 seconds.
In your own repository: wl setup
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The tour stopped before its end. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← Commands](../commands.md) · [All the pages](../../pages.md) · [wl setup →](setup.md)
