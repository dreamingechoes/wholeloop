# Claude Code

## Client contract

The local CLI version checked was Claude Code 2.1.341. The shared fixtures
exercise the native JSONL layout this adapter reads.

| Question | Answer | Checked in |
| --- | --- | --- |
| Skills and invocation | User skills live under the configuration directory's skills folder, and project skills under `.claude/skills`. Use a slash and the skill name with its arguments, such as `/wl-plan Trim names`. | [Skill locations and arguments](https://code.claude.com/docs/en/skills) and the installer tests. |
| Configuration and rules | `CLAUDE_CONFIG_DIR` moves the user configuration. The user rule belongs in `settings.json`. At project scope install prints `.claude/settings.local.json` and also checks `.claude/settings.json`. | [Settings files and precedence](https://code.claude.com/docs/en/settings) and the settings-file tests. |
| Command limits | The Bash allow rule covers plain wholeloop calls. When sandboxing is enabled, filesystem and network settings also constrain shell commands and their children. | [Permissions](https://code.claude.com/docs/en/permissions) and [sandboxing](https://code.claude.com/docs/en/sandboxing). |
| Folder access | `permissions.additionalDirectories` in the user settings lets a session edit a folder outside its working directory. Install adds it to plain JSON and leaves any other file alone. A headless turn reads no user settings. | A session of 2.1.356 on macOS edited the folder and not the store, and the access tests. |
| Headless writes | An absolute path in a rule takes two leading slashes, `Edit` covers every tool that changes a file, and a linked folder needs both of its ends. The rule is a pattern, so brackets in a folder name are escaped. | Turns of 2.1.357 on macOS with each form, listed in [#471](https://github.com/dreamingechoes/wholeloop/issues/471), and the access tests. |
| Guidance | The adapter reports `CLAUDE.md` alongside shared guidance. | [Project instructions](https://code.claude.com/docs/en/memory) and the doctor tests. |
| Sessions and records | `CLAUDE_CODE_SESSION_ID` identifies the session, and `claude` is its process name. Project folders in the configuration directory hold JSONL transcripts and subagent records. | [The reader](sessions.ts) and the [native fixtures](../../test/fixtures/adapters/claude/fixture.json). |

## Client-tool evidence

Claude Code 2.1.341 records a named MCP call in an assistant tool-use block. Its tool-result
block pairs it to the response by the same ID. Verified with a local server returning a fixed count.

One tool for a turn of `wl`, checked with 2.1.357 and `npm run measure:tool`: `--setting-sources ''` also leaves the
person's servers out, so the turn gets the path of the file that declares the server with `--mcp-config`. With the
person's settings loaded, a rule of theirs that allows another tool would let it run. The first event of a printed
turn names each server as `connected`, `failed` or `needs-auth`, with the tools that it has. `wl` reads it with the
address of the service pointing nowhere and ends the client there.

## Installation and diagnosis

Set `CLAUDE_CONFIG_DIR` and `WHOLELOOP_HOME` to temporary paths to check a user
installation, or install the skills at project scope in a temporary repository.
Use `wl doctor claude` to check the rule and, inside a session, its records.

## First real change

The [M13 trial](https://github.com/dreamingechoes/wholeloop/issues/180) used Claude
Code to take slices from an initiative to reviewed changes and record their
outcomes.
