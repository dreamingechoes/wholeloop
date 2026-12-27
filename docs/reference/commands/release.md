<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl release**

# wl release

Record a merge, and write the release notes of the change.

Read the merge from the code host, and write what changed for whoever uses it.

```text
wl release <slug or pull request> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/release@1` or `wholeloop/outside-release@1`.

```text
$ wl release clear-dates
# feat(dates): name the month

Everybody reads the date of an invoice the same way.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1

## What changes
Everybody reads the date of an invoice the same way.

## Verified by wl
- The month has its name — test "the month has its name" passed in test; test "the month has its
  name" fails without the change, passes with it

Approvals: spec-and-result. Verify: standard.

## Checked by the person
Checked by the person: An invoice is easy to read — checked by the person (met). I read three

## Before release

- [ ] Set flag.new-dates to 25%.

Warning: before-release items left unchecked: Set flag.new-dates to 25%.
No deployment statuses or check runs for 9f2c41b.
To clean up the local build:
  wl clean clear-dates
The merged branch is still on origin. To remove it:
  git push origin --delete feat/clear-dates
Next: inspect the rollout with /wl-rollout clear-dates.
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | It is not merged yet. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl goal](goal.md) · [All the pages](../../pages.md) · [wl rollout →](rollout.md)
