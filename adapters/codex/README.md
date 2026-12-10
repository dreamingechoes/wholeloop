# Codex

The adapter follows the client contract in decision #191. This table records the local CLI surface that wholeloop uses.

| Question | Answer | Checked in |
| --- | --- | --- |
| Where it loads skills from, for the user and for one repository, and in which format | User skills live in `$HOME/.agents/skills/`. For a repository, Codex scans `.agents/skills/` from the working directory up to the repository root. Each skill is a folder with `SKILL.md`, whose front matter includes `name` and `description`. | [Codex agent skills](https://developers.openai.com/codex/skills), skill format and locations. |
| How the person invokes a skill, and whether a skill can be named with arguments | Type `$wl-plan` to select the skill and add the idea as text in the same prompt, such as `$wl-plan Filter empty rows`. Arguments are prompt text. `/skills` lists skills. | [Codex agent skills](https://developers.openai.com/codex/skills), explicit invocation, and [app-server](https://developers.openai.com/codex/app-server#start-a-turn-invoke-a-skill), an explicit mention with text. |
| How a command is allowed to run without asking each time, and where that rule lives | A Starlark rule `prefix_rule(pattern = ["wl"], decision = "allow")` matches a plain invocation of `wl`. User rules are under `$CODEX_HOME/rules/` (default `~/.codex/rules/`). A trusted project's active `.codex/` layer can also carry `rules/`. The usual file is `default.rules`. | [Codex rules](https://developers.openai.com/codex/rules) and [config basics](https://developers.openai.com/codex/config-basic). `codex-cli 0.175.0`: `codex execpolicy check --rules <file> -- wl status` returned `allow` for that prefix. |
| Which guidance files it reads besides `AGENTS.md` | `AGENTS.override.md` takes precedence in the same directory. Codex walks from the project root to the working directory and can read configured `project_doc_fallback_filenames` after the standard names. It also checks the Codex home directory. | [Codex AGENTS.md guide](https://developers.openai.com/codex/guides/agents-md), precedence and fallbacks. |
| Which environment variable, if any, tells a command which session it runs in | `CODEX_THREAD_ID` identifies the recorded thread. Outside a session it can be absent. | `codex-cli 0.175.0`: checked the shell environment and matched `CODEX_THREAD_ID` against the rollout's `session_meta.id`. |
| Where and in which format it records each session, and whether it records token usage per response, tool calls and the skill a message invoked | Saved local sessions use `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl`. The timestamped records include thread metadata, user messages, function and custom tool calls, and `token_count` events with latest and cumulative usage. Explicit skills are mentions in the prompt text. The adapter can read a retained mention and leaves implicit skill selection unknown. | `codex-cli 0.175.0`: inspected rollout record types, message roles, call IDs and the usage fields. [Codex agent skills](https://developers.openai.com/codex/skills) documents explicit and implicit invocation. |
| How a session is resumed, and whether two sessions in one repository can run at once | `codex resume <id>` or `codex resume --last` resumes an interactive session. `codex exec resume <id>` resumes a non-interactive one. Separate sessions can run at once in the same checkout and keep separate IDs and files. | [Codex CLI features](https://developers.openai.com/codex/cli/features). `codex-cli 0.175.0`: `codex resume --help` and `codex exec resume --help`, and separate rollout files with the same working directory and overlapping timestamps. |

## Sandbox permissions

The rule for `wl` only matches `wl` commands. The installer leaves the sandbox and
approval settings to you. You can approve each request that needs more access. For repeated
use, apply a workspace permission profile for this repository. Set
`features.network_proxy = true` in the active configuration and
`permissions.<name>.network.enabled = true` in the profile, then allow only the hosts the
commands need. Use either permission profiles or the older sandbox settings for a session.
See the [Codex rules](https://learn.chatgpt.com/docs/agent-configuration/rules) and
[permission profiles](https://learn.chatgpt.com/docs/permissions).

| What needs access | Setting | Checked in |
| --- | --- | --- |
| Worktree setup, such as `npm ci` | Allow the package registry's exact host in `network.domains`. Use the registry the repository's package manager actually contacts. | [Permission profiles, configuration spec](https://learn.chatgpt.com/docs/permissions#configuration-spec), network domains and proxy. |
| Checks that start a local server | Bind the check server to loopback. In its workspace profile, set `network.allow_local_binding = true` and allow only the loopback host it uses in `network.domains`. Keep this profile for checks that need a listener. | [Permission profiles, local and private networks](https://learn.chatgpt.com/docs/permissions#local-and-private-networks). In Codex CLI 0.175.0 on macOS, a loopback listener was refused with the workspace profile and with a loopback allowlist alone. It bound with `allow_local_binding` enabled. |
| `wl learn` with a production check | Set the exact site host to `"allow"` in `network.domains`. Enable the proxy so the domain rules apply. | [Permission profiles, configuration spec](https://learn.chatgpt.com/docs/permissions#configuration-spec), network domains and proxy. |
| `wl pr` and `wl release` | Allow the host `gh` uses for the API and the HTTPS origin's host for Git. For GitHub.com those are `api.github.com` and `github.com`. If Git uses SSH and cannot use the proxy, approve the individual Git request. | [Permission profiles, outbound network](https://learn.chatgpt.com/docs/permissions#configuration-spec) and [Codex sandboxing](https://learn.chatgpt.com/docs/sandboxing), command boundaries. |
