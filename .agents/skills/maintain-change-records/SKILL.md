---
name: maintain-change-records
description: Change an event that wholeloop records or the JSON that it prints, without breaking the records that people already have. Use when a change to this repository adds or alters a field, an event type or a schema.
---

# Change what is recorded or printed

## When to use it

`wl` has to remember something new about a run, or a script has to read something new from `--json`.

## Read first

1. [JSON contracts](../../../docs/reference/contracts.md), for what keeps a version and what needs another one.
2. [How a schema is written](../../../src/contracts/schema.ts).
3. For an event, [the events](../../../src/contracts/events.ts) and the folder `src/state/areas`, where each part
   says what an event does to its run.

## Steps

1. **Look for a field that already says it.** A second place for the same fact will say something else one day.
2. **Declare it** in `src/contracts`, as an optional field or a new event type. A new type or schema needs [its class](../../../src/contracts/stability.ts).
3. **For an event**, add what it does to the state in its file of `src/state/areas`, and record it with `appendEvent`.
4. **Say where a new event belongs**: its step in [`kinds.ts`](../../../src/cost/kinds.ts), its sentence in
   [`story.ts`](../../../src/log/story.ts), a line in `test/fixtures/events/recorded.jsonl` and its place in
   `test/cost/rollout.test.ts`.
5. **Decide what a new event means for a run that waits.** Any event says that somebody went on with the work, unless
   [`unattended`](../../../src/state/events.ts) names it. Search for who calls it. Look also at the
   [answers of a person](../../../src/person/heard.ts) and at `updatedAt` in [`project.ts`](../../../src/state/project.ts).
6. **Decide who can record it.** When it is a decision of the person, refuse anybody else, with a case of
   `refusedElsewhere` in its test. A turn with nobody there is stopped in [`guard.ts`](../../../src/run/guard.ts).
7. **For what is printed**, add a case to `test/contracts/commands.test.ts` with the real output of the command.
8. **Write the generated files again**: `npm run schemas`, and `npm run docs:examples` when a command changed. The
   change in `schemas/` is the one that others will see.
9. **Test a record of before** when the field is of an event that existed. It has to read as it did.

## Easy mistakes

- **A field that is required.** Every record of before is without it, and its line would be skipped.
- **A field that changes its meaning, or a value that a list no longer has.** Both need the next version.
- **Something worked out that is recorded.** Record what happened, and work out the rest when it is read.
- **The clock inside of the state.** The same events have to give the same state on any day.
- **More lines in a file that is at its limit.** The gate refuses it. The events of
  turns and of the factory are in `unattended-events.ts`, and the words that several entries share in `words.ts`.
- **A line of `recorded.jsonl` that is edited.** Those are the records that people have. Only add to it.

## Prove it

```sh
npm run schemas
npx vitest run test/contracts test/state test/cost test/log test/shared
npm run check
```
