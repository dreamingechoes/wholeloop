---
name: maintain-add-client
description: Add a coding client to wholeloop itself, with its adapter, its permissions, its sessions and the conformance cases. Use when a change to this repository makes wl work from a client that it does not know.
---

# Add a client

## When to use it

`wl` has to work from another coding client, and everybody should have it. For a client that only you use, write
[a module](../../../docs/extending/client.md#a-client-module) outside of this repository instead.

## Read first

1. [How to add a client](../../../adapters/README.md), whole. Its table says what each field is for, and how each
   client that exists answers it.
2. [The interface](../../../src/install/adapter.ts).
3. The adapter that looks most like yours, with its README and its fixtures.

## Steps

1. **Find out what the client does**, in the version that you have, and write each answer with its evidence in
   `adapters/<id>/README.md`. Leave a question open when nobody could check it, and say in the pull request what
   nobody tried with the real client.
2. **Write `adapters/<id>/adapter.ts`.** Only the required fields, and then each optional one that the client can
   really answer.
3. **Register it** in [`adapters/index.ts`](../../../adapters/index.ts).
4. **Add its fixtures** in `test/fixtures/adapters/<id>/`. The conformance cases find them by themselves.
5. **Add its sessions**, when it keeps a record on the disk: `readSession` first, and then `findSessions`.
6. **Add its turns without a person** (`headless`). The interface requires them, because `wl` can run any step alone.
   A client that has no way to do it does not fit yet, so find it out in step 1 and say it in the issue first.
7. **Look at the tests that go through all of the clients.** Search `test` for `ADAPTERS` and for the ids of the
   others: some have a list of what each one answers.
8. **Write it in the documentation**: each page that a search for the name of another client finds, such as
   [getting started](../../../docs/getting-started.md) and [the skills](../../../docs/reference/skills.md). Then run
   `npm run docs`.

## Easy mistakes

- **The name of the client in `src`, `skills` or `guides`.** Nothing there may know a client. What the core needs
  to know is a field of the interface.
- **A field that is guessed.** An optional field that is missing makes `wl` say that it does not know. A wrong one
  makes it say something false, such as the cost of another session.
- **A permission wider than `wl`.** The rule covers plain calls of `wl` and nothing else.
- **Settings that throw.** A person can have a broken file. Reading it gives no rule, and never an exception.
- **A test that finds the real client.** Set its configuration variables to a temporary folder in each case.

## Prove it

```sh
npx vitest run test/adapters test/install test/agent test/run test/workspace test/docs
npm run check
```

The first one shows the cases of the new client by its name. Then install it in a temporary project, as step 5 of
[the guide](../../../adapters/README.md#adding-a-client) does, and say in the pull request which version you tried.
