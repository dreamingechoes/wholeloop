---
name: maintain-add-host
description: Add a code host to wholeloop itself, behind the interface that GitHub and GitLab have, so that wl can open, follow and merge changes there. Use when a change to this repository supports another place for code and pull requests.
---

# Add a code host

## When to use it

`wl` has to open and follow changes in a host that is neither GitHub nor GitLab. When only the tasks are in another
place, a recipe is enough: use `maintain-add-source`.

## Read first

1. [Add a code host](../../../docs/extending/code-host.md).
2. [The interface](../../../src/hosts/types.ts), and [the one of the plans](../../../src/hosts/plan-host.ts).
3. The GitLab host, from [`gitlab.ts`](../../../src/hosts/gitlab.ts), and [its tests](../../../test/hosts/gitlab.test.ts).
4. [What others can see](../../../docs/contributing/code.md#what-others-can-see) in the map, for who calls each method.

## Steps

1. **Write how it is reached** in `src/hosts/<id>-api.ts`: its command line or its API, with the sign-in that the
   person already has. `wl` never keeps a credential.
2. **Write the host** in `src/hosts/<id>.ts`, with a file for each part, as GitLab has.
3. **Add its id** to `HostId`, to [`hostChoice` and `hostFor`](../../../src/hosts/index.ts) and to the setting `host`.
   `hostFor` also needs the shape of its addresses, to know the host of a change that was recorded.
4. **Add it to the contracts.** Search for `oneOf('github', 'gitlab')` in `src/contracts`: every one needs the new
   value. The outputs that are published cannot gain a value in the same version, and `test/contracts/schemas.test.ts`
   refuses it. Ask in the issue how to publish it before you go on. Then run `npm run schemas`.
5. **Search for the id and the command of the other hosts in the rest of `src`**, for the words, the templates and
   the files of its pipeline. In [`answer.ts`](../../../src/hosts/answer.ts), say how its command tells that the host
   is silent and that nobody signed in.
6. **Write a stand-in of its command line** in `test/fixtures`, that keeps each call, and the tests from a plan to
   what was learned.
7. **Write it in the documentation**: the page of the hosts, and each page that a search for GitLab finds.

## Easy mistakes

- **An operation that does something close.** What the host cannot do refuses, before any call. Look first at who
  calls it: a method that only gives a text to print cannot stop its command.
- **An unknown account that counts as one that can write.** `canWrite` is true only when the host says so.
- **No answer taken for an answer.** A host that is silent throws. A merge that nobody confirmed is not a merge.
- **A merge without its commit.** `mergeChange` names the head, and the host refuses when it has moved.
- **The name of the command outside of `src/hosts`.** A test looks for the names in its list. Add yours.

## Prove it

```sh
npm run schemas
npx vitest run test/hosts test/contracts test/pr test/publication test/drop test/setup test/release test/review
npm run check
```
