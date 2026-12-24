# OpenCode

## Client contract

The adapter follows the [adding-a-client guide](../README.md). The contract was
checked with OpenCode 2.3.2. The reader also supports the SQLite tables used
since OpenCode 1.14.

| Question | Answer | Checked in |
| --- | --- | --- |
| Skills | User skills live in the configuration directory's skills folder. The configuration directory is `OPENCODE_CONFIG_DIR`, then `$XDG_CONFIG_HOME/opencode`, then `~/.config/opencode`. Project skills are in `.opencode/skills`, with a `SKILL.md` in each skill folder. | [Skill discovery](https://opencode.ai/docs/skills/) and `opencode debug paths` with both configuration overrides. |
| Invocation | Use a mention such as `@wl-plan Trim names`. The mention and its arguments are prompt text. | [Skill loading](https://opencode.ai/docs/skills/) and the M16 rollout, which retained the text and recorded a skill load for `wl-plan`. |
| Rule | The v2 `permissions` list accepts a shell rule with resource `wl *` and effect allow. OpenCode allows every shell command when no rule says otherwise, so install prints a rule with resource `*` and effect ask first, then the `wl *` rule; for a `wl` call the later rule wins. `wl doctor opencode` reports the effect other shell commands get, the last `*` rule across the user files, `OPENCODE_CONFIG` and the project files winning. Install suggests `opencode.json` or the explicit user file in `OPENCODE_CONFIG`. It also checks `opencode.jsonc` and the files under `.opencode/` at project scope. The reader recognises the legacy `permission.bash` spelling. | [Permissions](https://opencode.ai/docs/permissions/) and the [configuration schema](https://opencode.ai/config.json). OpenCode 2.3.2 `opencode debug config --standalone` listed both spellings in both project locations and the custom user file. |
| Guidance | `CLAUDE.md` is a fallback in directories without `AGENTS.md`. | [Instructions](https://opencode.ai/docs/instructions/). |
| Session | `OPENCODE_SESSION_ID` matches the SQLite session id. The process name is `opencode`, even if a terminal helper sits between it and the shell. | The M16 trial matched the variable to a database row and checked process ancestry. |
| Records | The default is `~/.local/share/opencode/opencode.db`. `XDG_DATA_HOME` moves the data directory. `OPENCODE_DB` overrides the database path, with relative values resolved in the data directory. | `opencode debug paths` with a relative database override and the [M16 trial](https://github.com/dreamingechoes/wholeloop/issues/223). |
| Resuming and parallel sessions | Use `opencode --session <id>` or `opencode --continue` to resume work. Parallel sessions keep distinct ids and database rows. | `opencode --help` and the SQLite session records. |

## Client-tool evidence

OpenCode 2.3.2 records direct MCP arguments and results in the assistant tool part. Set
`codemode: false` on the bound server to expose the direct call. Code Mode stores program output
that may transform the tool result, so the person supplies the value there. Verified both modes
with a local server returning a fixed count.

One tool for a turn of `wl`, checked with 2.3.2 and `npm run measure:tool`: a permission named after the server and the
tool, after a rule that denies everything, offers that tool alone and as a direct call. `GET /api/mcp` of a private
`opencode serve` gives the state of each server. Its first answer is empty, because the connections start with it, and
it does not list the tools.

## Session evidence

[The reader](sessions.ts) opens SQLite read-only and supports both
`session_v2` and `session_message` or `session`, `message` and `part`. It prefers v2 when an id
appears in both generations. The older JSON file layout is outside this contract.

In the 2.3.2 records, `synthetic` and `system` messages are injected text.
A split assistant response shares its row id and carries usage once. Tool
results are part of the tool record and appear as other entries at completion.
Child sessions use `parent_id`, so their entries carry the child's stable id,
including the task prompt. In the v1 records, a compaction part is also other.
Reasoning tokens are added to output because the client counts them separately.

## Sandbox permissions

The [permission rules](https://opencode.ai/docs/permissions/) apply to tool calls.
The shell runs with the host user's filesystem, network and process permissions.
Worktree setup, loopback checks, deployed site checks and Git operations started
by `wl` inherit that authority. A separate shell command printed by `wl` needs its
own rule or approval.

Install adds an `external_directory` rule for the folder of specs and worktrees at the end of the
user's `permissions` list, because the last rule that matches decides. It leaves a file with the
older `permission` map alone and prints the rule. A session of 2.3.2 on macOS edited the folder
and not the store.

A headless turn grants edits by location-relative path. Reading the checked spec
from a build worktree also needs access to its directory in the common checkout.
The turn stops on the first recorded refusal so a later call cannot bypass it.

## Background service

`opencode serve --service` keeps the configuration it read at start, and `opencode run` goes
through a running service unless given `--standalone`. A permission change has no effect on
those runs until the service restarts. `wl doctor opencode` says so. Checked with OpenCode 2.3.2
in the [M17 trial](https://github.com/dreamingechoes/wholeloop/issues/237): a new rule took effect
in `opencode run --standalone` and not through the running service.

## Adapter and fixtures

[The adapter](adapter.ts) uses context for skill, configuration and database
paths. [The registry](../index.ts) uses the id `opencode`.
[The fixture manifest](../../test/fixtures/adapters/opencode/fixture.json) builds
a SQLite database from [records.sql](../../test/fixtures/adapters/opencode/records.sql),
including a split response and a child session.

## Gate

Run `npm run check` to exercise [the shared suite](../../test/adapters/conformance.test.ts).
[The OpenCode cases](../../test/adapters/opencode.test.ts) cover both generations,
database path overrides, `JSONC` and missing or malformed databases.

## Installation and diagnosis

Run `wl install opencode` and add the two rules it prints, in that order, if needed. Inside an
OpenCode session, `wl doctor opencode` should report the detected id, its readable entries
and the client permission notes. As a session's first command it may find no records yet, since
OpenCode writes them as turns complete; it says so rather than reporting them unreadable. From a terminal it can verify installation and
reports whether it detected a session.
Use the [temporary installation example](../README.md#adding-a-client) to isolate
`OPENCODE_CONFIG_DIR`, `XDG_DATA_HOME` and `WHOLELOOP_HOME`. A relative
`OPENCODE_CONFIG` is resolved from the working directory.

## First real change

The [M16 trial](https://github.com/dreamingechoes/wholeloop/issues/223) used the
adapter in a clone to take a pagination change from plan to a merged pull request
and learn. The trial confirmed that doctor read the active session and the cost
report could measure each step.
