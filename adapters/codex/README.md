# Codex

## Client contract

The adapter follows [decision #191](https://github.com/dreamingechoes/wholeloop/issues/191).
This table records the local CLI surface that wholeloop uses.

| Question | Answer | Checked in |
| --- | --- | --- |
| Where it loads skills from, for the user and for one repository, and in which format | User skills live in `$HOME/.agents/skills/`. For a repository, Codex scans `.agents/skills/` from the working directory up to the repository root. Each skill is a folder with `SKILL.md`, whose front matter includes `name` and `description`. | [Codex agent skills](https://learn.chatgpt.com/docs/build-skills), skill format and locations. |
| How the person invokes a skill, and whether a skill can be named with arguments | Type `$wl-plan` to select the skill and add the idea as text in the same prompt, such as `$wl-plan Filter empty rows`. Arguments are prompt text. `/skills` lists skills. | [Codex agent skills](https://learn.chatgpt.com/docs/build-skills), explicit invocation, and [app-server](https://learn.chatgpt.com/docs/app-server#start-a-turn-invoke-a-skill), an explicit mention with text. |
| How a command is allowed to run without asking each time, and where that rule lives | A Starlark rule `prefix_rule(pattern = ["wl"], decision = "allow")` matches a plain invocation of `wl`. User rules are under `$CODEX_HOME/rules/` (default `~/.codex/rules/`). Trusted projects can carry `.codex/rules/`. The installer suggests `default.rules` and also checks other `.rules` files in the scope. | [Codex rules](https://learn.chatgpt.com/docs/agent-configuration/rules) and [config basics](https://learn.chatgpt.com/docs/config-file/config-basic). `codex-cli 0.175.0`: `codex execpolicy check --rules <file> -- wl status` returned `allow` for that prefix. |
| Which guidance files it reads besides `AGENTS.md` | `AGENTS.override.md` takes precedence in the same directory. Codex walks from the project root to the working directory and can read configured `project_doc_fallback_filenames` after the standard names. It also checks the Codex home directory. | [Codex AGENTS.md guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md), precedence and fallbacks. |
| Which environment variable, if any, tells a command which session it runs in | `CODEX_THREAD_ID` identifies the recorded thread. Outside a session it can be absent. | `codex-cli 0.175.0`: checked the shell environment and matched `CODEX_THREAD_ID` against the rollout's `session_meta.id`. |
| Where and in which format it records each session, and whether it records token usage per response, tool calls and the skill a message invoked | Saved local sessions use `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl`. The timestamped records include thread metadata, user messages, function and custom tool calls, and `token_count` events with latest and cumulative usage. Explicit skills are mentions in the prompt text. The adapter can read a retained mention and leaves implicit skill selection unknown. | `codex-cli 0.175.0`: inspected rollout record types, message roles, call IDs and the usage fields. [Codex agent skills](https://learn.chatgpt.com/docs/build-skills) documents explicit and implicit invocation. |
| How a session is resumed, and whether two sessions in one repository can run at once | `codex resume <id>` or `codex resume --last` resumes an interactive session. `codex exec resume <id>` resumes a non-interactive one. Separate sessions can run at once in the same checkout and keep separate IDs and files. | [Codex CLI features](https://learn.chatgpt.com/docs/codex/cli). `codex-cli 0.175.0`: `codex resume --help` and `codex exec resume --help`, and separate rollout files with the same working directory and overlapping timestamps. |

## Client-tool evidence

Codex CLI 0.177.3 records an MCP call in an `item_completed` event with the `McpToolCall` item.
The item has the server, tool, arguments and result, including when a program invoked it. Verified
with a local server returning a fixed count.

One tool for a turn of `wl`, checked with 0.180.0 and `npm run measure:tool`: `enabled_tools` limits a server, and
`enabled = false` turns another one off. A tool also needs `approval_mode = "approve"`, because the client cancels a
call that would ask somebody. `mcpServerStatus/list` of `codex app-server` gives the state and the tools of each server
without a turn. Turning off a name that has no table is an error, so apps and plugins are left out with their features.

## Session evidence

In the [first trial](https://github.com/dreamingechoes/wholeloop/issues/194), a nested Codex
process inherited the outer client's session variable. That attached events to the outer session.
The adapter now identifies the client by the executable name `codex`. In the
[next trial](https://github.com/dreamingechoes/wholeloop/issues/208), doctor chose the nearest
client process and showed the inherited variable it ignored.

The first trial also showed user-role messages injected by Codex and separate rollouts for its
automatic permission reviewer. [The reader](sessions.ts) classifies injected guidance, skill and
environment text and tool results as `other`. It marks reviewer entries with their thread id,
so cost can include the thread's usage and count it once. The second trial confirmed the
person's messages and the reviewer threads were reported separately.

## Sandbox permissions

The rule for `wl` only matches `wl` commands. The installer leaves the sandbox and
approval settings to you. You can approve each request that needs more access. For repeated
use, apply a workspace permission profile for this repository. Set
`features.network_proxy = true` in the active configuration and
`permissions.<name>.network.enabled = true` in the profile, then allow only the hosts the
commands need. Use either permission profiles or the older sandbox settings for a session.
See the [Codex rules](https://learn.chatgpt.com/docs/agent-configuration/rules) and
[permission profiles](https://learn.chatgpt.com/docs/permissions).

Install adds `sandbox_workspace_write.writable_roots` with the folder of specs and worktrees to the
user's `config.toml`. With a permission profile, multi-line strings or an inline table it changes
nothing and prints the lines. A headless turn starts with an empty list of extra roots. A session
of Codex 0.179.0 on macOS edited the folder and not the store.

| What needs access | Setting | Checked in |
| --- | --- | --- |
| Worktree setup, such as `npm ci` | Allow the package registry's exact host in `network.domains`. Use the registry the repository's package manager actually contacts. | [Permission profiles, configuration spec](https://learn.chatgpt.com/docs/permissions#configuration-spec), network domains and proxy. |
| Checks that start a local server | Bind the check server to loopback. In its workspace profile, set `network.allow_local_binding = true` and allow only the loopback host it uses in `network.domains`. Keep this profile for checks that need a listener. | [Permission profiles, local and private networks](https://learn.chatgpt.com/docs/permissions#local-and-private-networks). In Codex CLI 0.175.0 on macOS, a loopback listener was refused with the workspace profile and with a loopback allowlist alone. It bound with `allow_local_binding` enabled. |
| `wl learn` with a production check | Set the exact site host to `"allow"` in `network.domains`. Enable the proxy so the domain rules apply. | [Permission profiles, configuration spec](https://learn.chatgpt.com/docs/permissions#configuration-spec), network domains and proxy. |
| `wl pr` and `wl release` | Allow the host `gh` uses for the API and the HTTPS origin's host for Git. For GitHub.com those are `api.github.com` and `github.com`. If Git uses SSH and cannot use the proxy, approve the individual Git request. | [Permission profiles, outbound network](https://learn.chatgpt.com/docs/permissions#configuration-spec) and [Codex sandboxing](https://learn.chatgpt.com/docs/sandboxing), command boundaries. |

The first trial needed approval for worktree cleanup and checks, among other commands. In the
second, build setup was refused until the profile allowed the package registry. The printed
rule covers the wholeloop command prefix. The workspace profile and the approval settings
control whether the commands it runs or prints can use the network, bind a port or write to Git
metadata. See [the first trial](https://github.com/dreamingechoes/wholeloop/issues/194) and
[the second trial](https://github.com/dreamingechoes/wholeloop/issues/208).

## Adapter and fixtures

[`adapter.ts`](adapter.ts) uses `context` for skill, rule and record paths and delegates rollouts
to [`sessions.ts`](sessions.ts). [The registry](../index.ts) uses the id `codex`.
[The fixture manifest](../../test/fixtures/adapters/codex/fixture.json) supplies both scopes
and maps two hand-written rollouts under the temporary Codex home. It uses `<home>` and `<repo>`
for temporary paths. The fixture loader also accepts `<repo-key>` for clients that encode the
repository path in a directory name.

## Gate

`npm run check` runs the [shared suite](../../test/adapters/conformance.test.ts) against the
Codex fixtures. The [Codex cost tests](../../test/cost/codex.test.ts) still check cumulative
usage and reviewer totals, which depend on Codex's record format.

## Installation and diagnosis

`wl install codex` prints the rule path and notes for the sandbox. Inside a Codex session,
`wl doctor codex` should show the installed scope and rule, `$wl-plan Trim repeated spaces`,
which guidance files are present, the detected thread and where the record check stands.
From a plain terminal it can verify the installation and shows that no session was detected.
The [doctor tests](../../test/install/doctor-client.test.ts) check both cases with fixture homes.
Use project scope in a temporary Git repository to try the adapter with an isolated
`CODEX_HOME` and `WHOLELOOP_HOME`. Codex loads user skills from the home directory's
`.agents/skills` regardless of `CODEX_HOME`.

## First real change

The [first trial](https://github.com/dreamingechoes/wholeloop/issues/194) started a small change
with `$wl-plan`, built it in a worktree and opened a draft pull request after the person's
review. It also exposed the inherited session and sandbox approvals described above.
The [second trial](https://github.com/dreamingechoes/wholeloop/issues/208) repeated the path with
sessions side by side and recorded how nested sessions, reviewer threads and the workspace
permission profile behaved.
