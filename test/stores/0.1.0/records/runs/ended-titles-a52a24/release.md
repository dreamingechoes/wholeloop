# fix(titles): collapse repeated spaces

A title never has two spaces in a row, so nobody has to correct it by hand.

Merged as fa3bed7 on 2026-12-01: https://code.invalid/tour/titles/pull/1

## What changes
A title never has two spaces in a row, so nobody has to correct it by hand.

## Verified by wl
- Several spaces become one — test "several spaces become one" passed in test; test "several spaces become one" fails without the change, passes with it
- The ends of a title are trimmed — test "the ends are trimmed" passed in test; test "the ends are trimmed" fails without the change, passes with it

Approvals: spec-and-result. Verify: standard.
