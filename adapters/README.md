# Adapters: adding a coding client

The core and the shared skills use one client-neutral interface. To add a bundled client, add
`adapters/<id>/`, an entry in [the registry](index.ts), and its own fixtures. The gate runs
those fixtures without edits to shared tests, and checks that client names stay out of `src/`
and `skills/`.

To load a personal client module without rebuilding wholeloop, follow the [extension guide](../docs/extending/client.md#a-client-module). The same interface applies.

## The interface, field by field

| Field | What it is for | Claude Code | Codex | OpenCode |
| --- | --- | --- | --- | --- |
| `id`, `label` | Stable CLI id and display name. | `claude`, Claude Code | `codex`, Codex | `opencode`, OpenCode |
| `invoke(skill, args)` | The prompt the person types. | `/wl-plan Trim names` | `$wl-plan Trim names` | `@wl-plan Trim names` |
| `skillsDir(scope, context)` | Where `wl install` copies skill folders at user and project scope. | Config `skills`, `.claude/skills` | Home and project `.agents/skills` | Config `skills`, `.opencode/skills` |
| `settingsFile(scope, context)` | First documented location for the rule when it is missing. | User `settings.json` or project `.claude/settings.local.json` | `rules/default.rules` in the active scope | `opencode.json` in the active scope, or the user's `OPENCODE_CONFIG` |
| `settingsFiles(scope, context)` | Optional list of other local files the client reads for the scope. | `.claude/settings.json` | Other `.rules` files in the rules directory | JSON and JSONC in the config directory, project directories and their `.opencode` folders |
| `rule`, `ruleSnippet` | The name and pasteable form of the rule for plain `wl` calls. | `Bash(wl:*)` in a JSON allow list | `prefix_rule(pattern = ["wl"], decision = "allow")` | A `shell` permission for `wl *` in a JSON rule array |
| `hasRule(settingsText)` | Recognises the rule in each file without throwing on malformed text. | JSON allow list | Starlark rule | JSONC rules, including the legacy `permission.bash` form |
| `folderAccess` | Optional. The settings entry that lets the client edit the person's folder of specs and worktrees, how to recognise it, and the one insertion that adds it. | `permissions.additionalDirectories` | `sandbox_workspace_write.writable_roots` | An `external_directory` permission |
| `sandboxNote` | Optional. How the person lets `wl` run outside the client's sandbox, shown when `wl` cannot write its records. The store itself stays out of the client's reach. | `sandbox.excludedCommands` | The rule for `wl`, or an approval | None, because it has no sandbox |
| `installNotes` | Optional guidance shown at install and by `wl doctor <id>`. | None | Workspace permission profiles | Shell permissions and host authority |
| `guidanceFiles`, `guidanceOverrides` | Guidance besides `AGENTS.md`, and any file that takes precedence over it. | `CLAUDE.md` | `AGENTS.override.md` takes precedence | `CLAUDE.md` is a fallback |
| `session(env)`, `processNames` | The session id and executable names used to break ties when one client starts another. | `CLAUDE_CODE_SESSION_ID`, `claude` | `CODEX_THREAD_ID`, `codex` | `OPENCODE_SESSION_ID`, `opencode` |
| `readToolCalls` | Optional native records for observed MCP reads. | Paired call and result blocks | Completed MCP call event | Direct MCP tool part |
| `mcpServers` | Optional configured MCP server names used by recipe detection. | User and project declarations | User and project TOML | User and project JSON or JSONC |
| `headless.reach` | Optional. Asks the client, without a turn of a model, whether a turn can use one bound tool and nothing else, and returns what `start` needs to limit it. Leave it out when the client cannot limit a turn to one tool: `wl` then gives it none. Check it with `npm run measure:tool`. | The person's server file, with one allowed tool | One enabled tool, with the other servers off | One permission after denying everything |
| `headless.hosts` | The addresses that a turn needs, which the wrapper of `run.agent` receives. | `api.anthropic.com` | `api.openai.com` | `opencode.ai` |
| `headless.insideSandbox` | Optional. The same arguments without the client's own sandbox, for an environment that is one already and where the client cannot start another. | None | `danger-full-access` | None |
| `headless.problem` | Optional. Tells an error that every task would meet, such as no sign-in or the limit of the account, from one of the task, and gives the time when it ends if the client says it. Without it, each error parks its run. | Named errors and `rate_limit_event` | The words of the error | The name and the status of the error |
| `environment` | Declares `sessionVariables` and `configVariables` for doctor and test isolation. With `signInVariables`, also what a turn without a person receives to sign in, and the checks of a change do not. | `CLAUDE_CONFIG_DIR` moves configuration | `CODEX_HOME` moves rules and records | Configuration and data overrides in [the contract](opencode/README.md#client-contract) |
| `environment.homeFiles` | Optional. The files, by their path in a home, that a turn needs in the empty home of an environment. | None | The rule for `wl` | None |
| `readSession(id, context)` | Optional. Normalises the client's local records to time-ordered `SessionEntry` values, including subagents. | Project and subagent JSONL | Rollout JSONL | SQLite across two table generations |
| `findSessions(root, from, to, context)` | Optional. Finds sessions in the repository and time window for older events that recorded none. | Project folder and timestamps | Recorded working directory and timestamps | Session directory and entry timestamps |

Read paths and environment from [`AdapterContext`](../src/install/adapter.ts). It contains
the home, environment, repository root and, where available, the working directory.
For a subagent, use `subagent: true` and a stable `subagentId`. A response split over entries
shares one `message` id. A client with no local record leaves out `readSession` and cost shows
its steps as unknown.

## Adding a client

1. **Find out what the client does.** Where are skills loaded at each scope, in which
   format, and how are they invoked with arguments? Which guidance files win? What may a
   command run by the agent do without asking, including network, filesystem, local ports and
   other processes? Which rule and files apply? How do you identify, resume and distinguish
   sessions that run in parallel or inside another client? What do the records use for prompts,
   injected text, split responses, tool calls, results, usage and subagents?

   Done when the adapter README gives the versions and evidence for each answer. See
   [Claude Code](claude/README.md#client-contract), [Codex](codex/README.md#client-contract) and
   [OpenCode](opencode/README.md#client-contract). Compare [Codex's workspace profile](codex/README.md#sandbox-permissions)
   with [OpenCode's shell rules](opencode/README.md#sandbox-permissions).

2. **Write and register the adapter.** Use [`ClientAdapter`](../src/install/adapter.ts) and
   keep native parsing in the client folder. Read the formats you found in the versions you
   checked, and state what older formats you support. Add separately recorded reasoning tokens
   to `output`. Leave out counts with no field and name them in the adapter README.
   Point `settingsFile` at the first documented file. List other files in `settingsFiles` so
   install and doctor call `hasRule` on each. Check the client's effective policy in a session.

   Done when the registry can use the adapter. See [Claude Code](claude/adapter.ts),
   [Codex](codex/adapter.ts) and [OpenCode](opencode/adapter.ts).

3. **Supply native fixtures.** Under `test/fixtures/adapters/<id>/`, add `fixture.json` with
   environment, session id and expected paths at both scopes, plus `with-rule.txt` and
   `without-rule.txt`. Map source files to record paths relative to the fixture home. To build
   a SQLite record, use a SQL source with a target such as `{ "sqlite": "config/records.db" }`.
   Follow the timestamps and placeholders in the examples. Include a skill prompt, injected
   text, a split response, a tool result and a subagent.

   Done when the [shared suite](../test/adapters/conformance.test.ts) picks up the new fixtures
   from the registration. Compare the
   [Claude Code](../test/fixtures/adapters/claude/fixture.json),
   [Codex](../test/fixtures/adapters/codex/fixture.json) or
   [OpenCode](../test/fixtures/adapters/opencode/fixture.json) manifests.

4. **Run the gate.** Run `npm run check` in this repository. Done when its final line starts
   with `CHECK PASS` and the new client's cases run. Keep format-specific cases with the
   client, such as [Claude Code's turn records](../test/cost/cost.test.ts),
   [Codex's cumulative usage](../test/cost/codex.test.ts) and
   [OpenCode's older tables](../test/adapters/opencode.test.ts).

5. **Install and diagnose in temporary directories.** Point the adapter's `configVariables`
   and `WHOLELOOP_HOME` at temporary paths. When skill paths come from the real home, as with
   Codex user scope, use project scope in a temporary Git repository. The commands below check
   the OpenCode user installation and put the printed rule in its temporary config.

   ```sh
   (
     set -eu
     wl_scratch=$(mktemp -d "${TMPDIR:-/tmp}/wl-client.XXXXXXXX")
     git init -q "$wl_scratch/project"
     cd "$wl_scratch/project"
     export WHOLELOOP_HOME="$wl_scratch/store"
     export OPENCODE_CONFIG_DIR="$wl_scratch/config"
     export XDG_DATA_HOME="$wl_scratch/data"
     unset OPENCODE_CONFIG OPENCODE_DB OPENCODE_SESSION_ID
     wl install opencode
     printf '%s\n' '{"permissions":[{"action":"shell","resource":"wl *","effect":"allow"}]}' > "$OPENCODE_CONFIG_DIR/opencode.json"
     wl doctor opencode
   )
   ```

   Done when doctor finds the skills and rule, and a client session started with the same
   overrides reports the right session and readable entries or an explanation. See
   [Claude Code](claude/README.md#installation-and-diagnosis),
   [Codex](codex/README.md#installation-and-diagnosis) and
   [OpenCode](opencode/README.md#installation-and-diagnosis).

6. **Take a small change to a pull request.** In a real repository, invoke the plan skill as
   doctor shows. Have the person approve the spec and test the build before publishing.
   Done when the project's checks pass, the pull request is open, and the trial records what
   it learned about sessions, cost and permissions. See the [Claude Code](claude/README.md#first-real-change),
   [Codex](codex/README.md#first-real-change) and [OpenCode](opencode/README.md#first-real-change) trials.
