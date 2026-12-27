<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Add a code host**

# Add a code host

Use wl with a code host that is not GitHub or GitLab.

## What a host answers

The [CodeHost interface](../../src/hosts/types.ts) describes the exchanges the loop needs:
repository and issue reads, change request creation and updates, merge state, commit checks, preview
deployments, comments and hosted review. A host also says which accounts can write to the repository
and which checks failed on a commit, because the factory needs both before it goes back to a
[draft](../reference/factory.md#what-an-open-pull-request-gets).

The [GitHub implementation](../../src/hosts/github.ts) and [GitLab
implementation](../../src/hosts/gitlab.ts) translate the host-specific CLI and API responses into
those common contracts. The CLI's own sign-in provides credentials.

To add a host, implement the interface in `src/hosts/`, register the choice in `src/hosts/index.ts`,
and add its configuration value and optional host contract value. Use the host's vocabulary for
human output. Keep the existing JSON keys and normalise responses to the same recorded evidence. Any
unsupported operation must refuse before making a host call.

Supply the host’s template paths to the repository template inventory. Exercise the new
implementation through a disposable Git repository and a fixture CLI on PATH that records every
call. Include a plan-to-learn flow and test its refusal paths.

<!-- navigation: npm run docs writes it -->

---

[← Add a client](client.md) · [All the pages](../pages.md) · [Interface reference →](interfaces.md)
