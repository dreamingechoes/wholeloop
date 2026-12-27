<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Add a code host**

# Add a code host

> **In short.** `wl` opens pull requests on GitHub and on GitLab. Another place needs a part of the code that answers
> the same questions, and this page says which ones.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [What a host answers](#what-a-host-answers)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

Your code is in another place, and you want to contribute the part that is missing.

**You can use `wl` without it.** Research, plan, build and commit need no code host. You push and open the pull request
by yourself.

## What a host answers

The [CodeHost interface](../../src/hosts/types.ts) describes the exchanges the loop needs:
repository and issue reads, change request creation and updates, merge state, commit checks, preview
deployments, comments and hosted review. A host also says which accounts can write to the repository
and which checks failed on a commit, because the factory needs both before it goes back to a
[draft](../reference/factory.md#what-an-open-pull-request-gets).

The [GitHub implementation](../../src/hosts/github.ts) and [GitLab implementation](../../src/hosts/gitlab.ts) translate
the host-specific CLI and API responses into those common contracts. The CLI's own sign-in provides credentials.

To add a host, implement the interface in `src/hosts/`, register the choice in `src/hosts/index.ts`,
and add its configuration value and optional host contract value. Use the host's vocabulary for
human output. Keep the existing JSON keys and normalise responses to the same recorded evidence. Any
unsupported operation must refuse before making a host call.

Supply the host’s template paths to the repository template inventory. Exercise the new
implementation through a disposable Git repository and a fixture CLI on PATH that records every
call. Include a plan-to-learn flow and test its refusal paths.

## Situations that you will meet

**Your host cannot do one of the things.** Say so before you call it. A clear *this host cannot do that* is better than
half a pull request.

**It is the same as GitHub, at another address.** Then you do not need any of this. Sign in with `gh` at that address.

## Questions

**Is it enough to pass the tests with a fixture?** For the repository, yes. Say in the pull request whether you also
tried it with a real account.

**Related:** [Find your way in the code](../contributing/code.md) · [Interface reference](../reference/interfaces.md)

<!-- navigation: npm run docs writes it -->

---

[← Add a client](client.md) · [All the pages](../pages.md) · [Find your way in the code →](../contributing/code.md)
