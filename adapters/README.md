# Adapters: adding a coding client

The `wl` core and the skills know nothing about any coding client. Everything a client does
differently lives here, in `adapters/<client>/`, and adding a client means adding a folder: no
change to `src/` or `skills/`. A test enforces it: no file in either may name a client.

Each adapter is one object implementing `ClientAdapter` (`src/install/adapter.ts`), registered by
its id in `adapters/index.ts`. Claude Code's, in `adapters/claude/adapter.ts`, is the reference.

## The interface, field by field

| Field | What it is for | Claude Code |
| --- | --- | --- |
| `id` | The name used on the command line, as in `wl install <id>`, and recorded with each session. Short, lowercase, stable. | `claude` |
| `label` | The client's name as people know it, used in messages. | `Claude Code` |
| `skillsDir(scope, context)` | Where the client loads skills from, for the user (`scope: 'user'`) or for one repository (`'project'`). `wl install` copies each `skills/<name>/` folder there. | The `skills` folder of its configuration directory, which `CLAUDE_CONFIG_DIR` moves, or `.claude/skills` in the repository. |
| `settingsFile(scope, context)` | The file holding the client's permission rules, where `wl install` checks for the rule below. | `settings.json` for the user, `.claude/settings.local.json` for a repository. |
| `rule` | The one permission rule that lets skills run `wl` without asking each time. Skills always call plain `wl ...`, one command per call, so one rule covers them. | `Bash(wl:*)` |
| `ruleSnippet` | The rule as the person would paste it into the settings file, printed when it is missing. `wl install` never edits the client's settings itself. | `{ "permissions": { "allow": ["Bash(wl:*)"] } }` |
| `guidanceFiles` | Repository guidance files this client reads besides `AGENTS.md`. `wl plan start` lists the first one present, and lessons can be adopted into it. | `CLAUDE.md` |
| `hasRule(settingsText)` | Whether a settings file's text already allows `wl`, so `wl install` and `wl doctor` stay quiet when it does. It must not throw on malformed text. | Parses the JSON and looks for a `Bash(wl ...)` allow entry. |
| `session(env)` | The id of the client session `wl` is running in, read from the environment the client gives the commands it runs, or `null` outside one. Every event `wl` records carries it as `session: { client, id }`, so what a step cost can later be read from the client's own files. | `CLAUDE_CODE_SESSION_ID` |

`context` carries the home directory, the environment and the repository root. Read paths from
it, never from `process.env` or a hard-coded home, so tests can point an adapter anywhere.

## Adding a client

1. **Find out what the client does.** Where it loads skills from and in which format, how it
   allows a command to run without asking, which guidance files it reads, and which environment
   variable tells a command which session it runs in. Write each answer down with where you
   checked it, such as the client's documentation or a version you ran.
2. **Write the adapter** in `adapters/<id>/adapter.ts`, starting from Claude Code's, and register
   it in `adapters/index.ts`. Keep any parsing of the client's own files in that folder too.
3. **Copy the tests.** `test/install/install.test.ts` installs, checks and removes skills for a
   client in temporary directories; run the same cases for the new one. `test/cli/session.test.ts`
   shows how to test `session(env)`.
4. **Run the gate**, `npm run check`, which also fails if a client's name reaches `src/` or
   `skills/`.
5. **Try it for real.** Install the skills into the client with `wl install <id>`, run `/wl-plan`
   on a small change in a real repository, and take it to a pull request. A client counts as
   supported once a trial on real work passes with it, not when its tests do.
