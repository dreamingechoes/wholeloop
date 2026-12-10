# Adapters: adding a coding client

The `wl` core and the skills know nothing about any coding client. Everything a client does
differently lives here, in `adapters/<client>/`, and adding a client means adding a folder: no
change to `src/` or `skills/`. A test enforces it: no file in either may name a client.

Each adapter is one object implementing `ClientAdapter` (`src/install/adapter.ts`), registered by
its id in `adapters/index.ts`. See [the Codex contract](codex/README.md) for what was checked on
the second client.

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
| `installNotes` | Optional permission guidance printed when the skills are installed. | None. | Which checks and host operations need network or local binding, and the settings for each. |
| `guidanceFiles` | Repository guidance files this client reads besides `AGENTS.md`. `wl plan start` lists the first one present, and lessons can be adopted into it. | `CLAUDE.md` | `AGENTS.override.md`, which takes precedence over `AGENTS.md` in an active session. |
| `hasRule(settingsText)` | Whether a settings file's text already allows `wl`, so `wl install` and `wl doctor` stay quiet when it does. It must not throw on malformed text. | Parses the JSON and looks for a `Bash(wl ...)` allow entry. | Recognises the allowed `wl` prefix in the rules file. |
| `session(env)` | The id of the client session `wl` is running in, read from the environment the client gives the commands it runs, or `null` outside one. Every event `wl` records carries it as `session: { client, id }`, so what a step cost can later be read from the client's own files. | `CLAUDE_CODE_SESSION_ID` | `CODEX_THREAD_ID` |
| `processNames` | Executable names used to identify the nearest ancestor when several clients recognise inherited session variables. With no matching ancestor, the command records no session. | `claude` | `codex` |
| `readSession(id, context)` | Optional. The entries of one session, subagents included, in time order, reduced to `SessionEntry`: who wrote each one (`person`, `agent` or `other`), the skill a person's message invoked, a response's id so a response split over entries counts once, its tool calls and token usage. `wl cost` measures every step from these. Leave it out if the client keeps no local record; its steps are then reported as unknown. | Reads `projects/*/<id>.jsonl` under its configuration directory and the session's `subagents/` folder (`adapters/claude/sessions.ts`). A line it does not recognise is skipped. | Reads local rollout JSONL under the configuration directory. Repeated cumulative usage is counted once. |
| `findSessions(root, from, to, context)` | Optional. The client's sessions in a repository with an entry between two times, nearest first, for runs recorded before events named their session. | Looks in the project folder named after the repository's path, skipping files last written before the step. | Matches the recorded working directory and time window. |

`context` carries the home directory, the environment and the repository root. Read paths from
it, never from `process.env` or a hard-coded home, so tests can point an adapter anywhere.
For a subagent's entries, set `subagent: true` and a stable `subagentId` for the thread. This
lets the cost report add up its tokens without counting the thread twice when it spans steps.

## Adding a client

1. **Find out what the client does.** Where it loads skills from and in which format, how it
   allows a command to run without asking, which guidance files it reads, which environment
   variable tells a command which session it runs in, and where and in which format it records
   each session. Write each answer down with where you checked it, such as the client's
   documentation or a version you ran.
2. **Write the adapter** in `adapters/<id>/adapter.ts`, starting from Claude Code's, and register
   it in `adapters/index.ts`. Keep any parsing of the client's own files in that folder too.
3. **Copy the tests.** `test/install/install.test.ts` installs, checks and removes skills for a
   client in temporary directories; run the same cases for the new one. `test/cli/session.test.ts`
   shows how to test `session(env)`, and `test/cost/cost.test.ts` how to test reading sessions
   from fixture files.
4. **Run the gate**, `npm run check`, which also fails if a client's name reaches `src/` or
   `skills/`.
5. **Try it for real.** Install the skills into the client with `wl install <id>`, run `/wl-plan`
   on a small change in a real repository, and take it to a pull request. A client counts as
   supported once a trial on real work passes with it, not when its tests do.
