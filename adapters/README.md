# Adapters: adding a coding client

The `wl` core and the skills know nothing about any coding client. Everything a client does
differently lives here, in `adapters/<client>/`, and adding a client means adding a folder: no
change to `src/` or `skills/`. A test enforces it: no file in either may name a client.

Each adapter is one object implementing [`ClientAdapter`](../src/install/adapter.ts), registered by
its id in [`adapters/index.ts`](index.ts). See [the Codex contract](codex/README.md) for the
evidence from adding the second client.

## The interface, field by field

| Field | What it is for | Claude Code | Codex |
| --- | --- | --- | --- |
| `id` | The name used on the command line, as in `wl install <id>`, and recorded with each session. Short, lowercase, stable. | `claude` | `codex` |
| `label` | The client's name as people know it, used in messages. | `Claude Code` | `Codex` |
| `invoke(skill, args)` | The prompt the person types. The core asks the active client, the only installed client outside a session, or the default. | `/wl-build trim-names` | `$wl-build trim-names` |
| `skillsDir(scope, context)` | Where the client loads skills from, for the user (`scope: 'user'`) or for one repository (`'project'`). `wl install` copies each `skills/<name>/` folder there. | The `skills` folder of its configuration directory, which `CLAUDE_CONFIG_DIR` moves, or `.claude/skills` in the repository. | `$HOME/.agents/skills` for the user and `.agents/skills` at the repository root. |
| `settingsFile(scope, context)` | The file holding the client's permission rules, where `wl install` checks for the rule below. | `settings.json` for the user, `.claude/settings.local.json` for a repository. | `$CODEX_HOME/rules/default.rules` (`~/.codex` by default), or `.codex/rules/default.rules` in a trusted repository. |
| `rule` | The one permission rule that lets skills run `wl` without asking each time. Skills always call plain `wl ...`, one command per call, so one rule covers them. | `Bash(wl:*)` | `prefix_rule(pattern = ["wl"], decision = "allow")` |
| `ruleSnippet` | The rule as the person would paste it into the settings file, printed when it is missing. `wl install` never edits the client's settings itself. | `{ "permissions": { "allow": ["Bash(wl:*)"] } }` | The same Starlark rule, ready to paste. |
| `installNotes` | Optional permission guidance printed at install and by `wl doctor <id>`. | None. | Which checks and host operations need network or local binding, and the settings for each. |
| `guidanceFiles` | Repository guidance files this client reads besides `AGENTS.md`. `wl plan start` lists the first one present, and lessons can be adopted into it. | `CLAUDE.md` | `AGENTS.override.md`, which takes precedence over `AGENTS.md` in an active session. |
| `hasRule(settingsText)` | Whether a settings file's text already allows `wl`, so `wl install` and `wl doctor` stay quiet when it does. It must not throw on malformed text. | Parses the JSON and looks for a `Bash(wl ...)` allow entry. | Recognises the allowed `wl` prefix in the rules file. |
| `session(env)` | The id of the client session `wl` is running in, read from the environment the client gives the commands it runs, or `null` outside one. Every event `wl` records carries it as `session: { client, id }`, so what a step cost can later be read from the client's own files. | `CLAUDE_CODE_SESSION_ID` | `CODEX_THREAD_ID` |
| `environment` | Declare `sessionVariables` and `configVariables` so doctor names ignored variables and tests isolate every client from the real environment. | `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CONFIG_DIR` | `CODEX_THREAD_ID`, `CODEX_HOME` |
| `processNames` | Executable names used to identify the nearest ancestor when several clients recognise inherited session variables. With no matching ancestor, the command records no session. | `claude` | `codex` |
| `readSession(id, context)` | Optional. The entries of one session, subagents included, in time order, reduced to `SessionEntry`: who wrote each one (`person`, `agent` or `other`), the skill a person's message invoked, a response's id so a response split over entries counts once, its tool calls and token usage. `wl cost` measures every step from these. Leave it out if the client keeps no local record; its steps are then reported as unknown. | Reads `projects/*/<id>.jsonl` under its configuration directory and the session's `subagents/` folder (`adapters/claude/sessions.ts`). A line it does not recognise is skipped. | Reads local rollout JSONL under the configuration directory. Repeated cumulative usage is counted once. |
| `findSessions(root, from, to, context)` | Optional. The client's sessions in a repository with an entry between two times, nearest first, for runs recorded before events named their session. | Looks in the project folder named after the repository's path, skipping files last written before the step. | Matches the recorded working directory and time window. |

`context` carries the home directory, the environment and the repository root. Read paths from
it, never from `process.env` or a hard-coded home, so tests can point an adapter anywhere.
For a subagent's entries, set `subagent: true` and a stable `subagentId` for the thread. This
lets the cost report add up its tokens without counting the thread twice when it spans steps.

## Adding a client

1. **Find out what the client does.** Answer these questions from its documentation or by running
   the client.

   - Where does it load user and project skills from? What format do they use, and how does the
     person invoke one with arguments?
   - What rule allows a plain `wl` command, and where does the rule live at each scope? Which
     sandbox settings or approvals do worktree setup, loopback checks, production checks and
     code host access need?
   - Which guidance files does it read, and which takes precedence?
   - Which environment variable identifies its session? What process names identify the client
     when started from inside another client? Can it resume a session or run two side by side?
   - Where are the session records? How do they mark the person's prompt, the skill it invokes,
     split responses, usage, tool calls and results, injected text and subagent threads?

   Done when the client's README records each answer with a documentation link or the version
   and what you checked. See the [Codex answers](codex/README.md#client-contract),
   [session evidence](codex/README.md#session-evidence) and
   [sandbox permissions](codex/README.md#sandbox-permissions).

2. **Write and register the adapter.** Implement the fields above in `adapters/<id>/adapter.ts`.
   Keep paths relative to `context` and native record parsing in the client folder. Omit the
   reader when the client keeps no local record, so cost can report those steps as unknown.
   Done when the adapter is registered in [`adapters/index.ts`](index.ts) and client details
   live in its folder. See the [Codex adapter](codex/README.md#adapter-and-fixtures).

3. **Supply native fixtures.** Under `test/fixtures/adapters/<id>/`, add `fixture.json` with
   the environment, session variable and id, and expected user and project paths. Add
   `with-rule.txt` and `without-rule.txt`. For a client with readable sessions, map
   the native files to their paths relative to the fixture home. For SQLite, map a SQL file to
   an object such as `{ "sqlite": "config/records.db" }`. The helper creates the database and
   runs the SQL before the adapter reads it. Follow
   the example's timestamps and use its path placeholders for temporary homes and repositories.
   Include a skill prompt, injected text, a split response, a tool result and a subagent.
   Done when the [shared suite](../test/adapters/conformance.test.ts) picks up the fixtures
   from the registration. See the [Codex fixtures](codex/README.md#adapter-and-fixtures).

4. **Run the gate.** In this repository, run `npm run check`. Done when its final line starts
   with `CHECK PASS` and the shared suite runs the new client's cases. It reports skipped record
   cases for a client with no reader. Keep tests for format-specific behaviour alongside the
   adapter's other tests. See [what the gate checks for Codex](codex/README.md#gate).

5. **Install and diagnose.** Run `wl install <id>` and add the rule it prints if needed.
   Start the client in a temporary project and run `wl doctor <id>` inside it. Done when
   the skills and rule are found at the installed scope, the invocation and guidance match the
   client, and doctor names the right session and reports readable entries or explains why
   records are unavailable. See the [Codex installation and diagnosis](codex/README.md#installation-and-diagnosis).

6. **Take a small change to a pull request.** In a real repository, invoke the plan skill as
   doctor shows. Have the person approve the spec and test the build before publishing the pull
   request. Done when the project's checks pass, the pull request is open, and the trial records
   any session, cost or permission behaviour the earlier steps missed. See the
   [Codex trials](codex/README.md#first-real-change).
