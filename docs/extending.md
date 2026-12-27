# Extending wholeloop

Wholeloop's [client adapters](philosophy.md#adapter), [recipes](philosophy.md#recipe) and
repository [integration points](philosophy.md#integration-point) let a team add its own tools
and steps. A [binding](philosophy.md#binding) uses a named [channel](philosophy.md#channel).
Start with the modules that ship with the CLI, then try the examples in a disposable project.

## Walk through the Claude Code adapter

The [Claude Code adapter](../adapters/claude/adapter.ts) implements the client interface.
Follow its code in this order:

1. `invoke` builds the skill invocation from its name and arguments. `skillsDir` and `settingsFile`
   use the supplied scope and context to locate user or project skills and permission settings.
   The adapter's `rule`, `ruleSnippet` and `hasRule` describe and recognise the plain `wl` command rule.
2. The [headless module](../adapters/claude/headless.ts) builds native [headless turn](philosophy.md#headless-turn) arguments and reads
   the client's stream for its session id, commands and refusals. The core controls the permitted
   paths and the policy's step.
3. The [session reader](../adapters/claude/sessions.ts) interprets the native [session](philosophy.md#session) records as common
   entries. Cost and the person's recorded answers use that interface.
4. [The registry](../adapters/index.ts) supplies the bundled adapters to the core. The
   [conformance suite](../test/adapters/conformance.test.ts) exercises installation, rules, sessions
   and native headless traces against disposable fixtures. See the [adapter guide](../adapters/README.md)
   for the full contribution workflow.

## Add a code host

The [CodeHost interface](../src/hosts/types.ts) describes the exchanges the loop needs:
repository and issue reads, change request creation and updates, merge state, commit checks,
preview deployments, comments and hosted review. A host also says which accounts can write to the
repository and which checks failed on a commit, because the factory needs both before it goes back
to a [draft](autonomy.md#get-a-draft-to-green). The [GitHub implementation](../src/hosts/github.ts)
and [GitLab implementation](../src/hosts/gitlab.ts) translate the host-specific CLI and API
responses into those common contracts. The CLI's own sign-in provides credentials.

To add a host, implement the interface in `src/hosts/`, register the choice in
`src/hosts/index.ts`, and add its configuration value and optional host contract value.
Use the host's vocabulary for human output. Keep the existing JSON keys and normalise
responses to the same recorded evidence. Any unsupported operation must refuse before making
a host call. Supply the host’s template paths to the repository template inventory.
Exercise the new implementation through a disposable Git repository and a fixture CLI on PATH
that records every call. Include a plan-to-learn flow and test its refusal paths.

## Walk through the tracker recipe

The [GitHub issues recipe](../recipes/github-issues/recipe.json) detects `gh` on PATH. It declares
`tasks.queue` as a command returning open labelled issues with the number, title, body and URL.
The factory reads those fields as the source of the person's intent. The separate `tasks.comment`
binding takes its arguments from `WHOLELOOP_TASK_ID` and `WHOLELOOP_TASK_COMMENT`, reads the
comment text from stdin, and can send it only under an explicit comment grant.

`wl config detect` proposes an unbound recipe. `wl config apply github-issues` records the bindings
when the person chooses them. See the [factory guide](autonomy.md#take-work-from-a-tracker).
Experiments with tracker recipes use a fixture CLI and a fixture queue.

## Read tasks from another place

The factory reads its tasks from the command of `tasks.queue`, so any tracker with a command line or an
API can be a queue:

```text
wl config bind tasks.queue command "./scripts/tasks"
```

The command prints a JSON list, or one JSON object for each line. It ends with another code than 0 when
the tracker cannot be read, because an empty list means that there is nothing to do.

| Field | Needed | What it says |
| --- | --- | --- |
| `id` | Yes | A name that never changes, with letters, digits and `. _ / -` |
| `title` | Yes | What the work is called |
| `body` | Yes | Its text, with the acceptance criteria. It can be empty |
| `url` | No | Its page. Commits and pull requests link it |
| `priority` | No | A name of `queue-priorities`, or a number where 1 goes first |
| `position` | No | A number, its place in the column or the list |
| `createdAt` | No | An ISO date |
| `blockedBy` | No | The ids of what has to be finished before. Leave out what is finished already |
| `assignees` | No | A list of names. The factory leaves an item that somebody has, unless `queue-assigned` is `take` |
| `author` | No | The account that opened it. Without one, the factory only starts the task when [`queue-authors`](autonomy.md#say-whose-tasks-count) is `anyone` |
| `type` | No | The kind of work, such as `fix`. A `Type:` line in the text goes first |

For example, a tracker that prints `KEY`, `NAME`, `TEXT` and a level from 1 to 4 needs only another shape:

```sh
example-tracker list --state ready --json | node -e '
const cards = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
console.log(JSON.stringify(cards.map((card, position) => ({
  id: card.KEY,
  title: card.NAME,
  body: card.TEXT,
  priority: card.LEVEL,
  blockedBy: card.WAITS_FOR.filter(({ done }) => !done).map(({ KEY }) => KEY),
  position,
}))))
'
```

An optional field that cannot be read does not count, and the report names it. The exception is
`blockedBy`: the item stays until it is a list of ids. `wl factory next` shows the result without
starting anything.

The [github-milestone](../recipes/github-milestone/recipe.json) and
[github-column](../recipes/github-column/recipe.json) recipes work in this way. They take `priority: high`
and `type: fix` from the labels, and what an issue is blocked by from GitHub. The milestone one needs a `gh`
that knows the `blockedBy` field.

The [markdown-list](../recipes/markdown-list/recipe.json) recipe is for a person without a tracker. The
indented lines under a task are its text:

```markdown
- [ ] Trim titles in the export
  Type: fix
  Priority: high

  ## Acceptance criteria
  - [ ] A title with repeated spaces is exported with one
- [ ] Show the total in the summary
  Type: feat
  After: Trim titles in the export
```

The id of a task comes from its title, so a changed title is a new task. Tick the box when it is merged.

### Read one task again

A task can change while `wl` works on it. Before it publishes and before it merges, `wl` reads the task once more, and
[stops when nobody wants the change as it was](autonomy.md#look-at-the-task-again-before-others-see-the-work). A queue
often lists only what is ready to start, so a task that is not in it can still be open. This command reads one task,
wherever its card is:

```text
wl config bind tasks.item command "./scripts/task"
```

It gets the `id` of the task in `WHOLELOOP_TASK_ID` and its page in `WHOLELOOP_TASK_URL`, and prints one JSON object with
the fields of the queue and one more:

| Field | Needed | What it says |
| --- | --- | --- |
| `state` | Yes | `open` or `closed`. A task that somebody discarded is closed too |
| `card` | No | Where its card is: the name of its column, or a list with the names of its labels |

With the tracker of the example above, whose cards say if they are finished:

```sh
example-tracker show "$WHOLELOOP_TASK_ID" --json | node -e '
const card = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
console.log(JSON.stringify({
  id: card.KEY,
  title: card.NAME,
  body: card.TEXT,
  state: card.FINISHED ? "closed" : "open",
  card: card.COLUMN,
}))
'
```

Print the text and the link in the same way as the queue does, because `wl` compares both. The command ends with another code than 0
when the task cannot be read, and with 0 and no output when there is no such task.

`wl` also reads the task after it made it or moved its card, to
[see that it is as it was asked](autonomy.md#see-that-each-action-had-its-effect). Without `card`, it cannot see where a card is, and says so.

Every recipe that has a queue brings this command, and a policy keeps the one that you had
when you granted it.

## Move the cards of another tracker

The command of `tasks.move` puts a card where its work is, with the
[names that you gave to the states](autonomy.md#show-the-work-on-your-board):

```text
wl config bind tasks.move command "./scripts/move-card"
```

| Variable | What it has |
| --- | --- |
| `WHOLELOOP_TASK_ID` | The `id` of the item |
| `WHOLELOOP_TASK_URL` | Its page, or nothing |
| `WHOLELOOP_TASK_STATE` | `taken`, `waiting`, `review`, `done` or `returned` |
| `WHOLELOOP_TASK_TO` | Your name for that state |
| `WHOLELOOP_TASK_FROM` | The last name that `wl` gave to the card. Empty the first time |

It ends with one of these codes:

| Code | What it means |
| --- | --- |
| 0 | The card is in its new place, also when it was there before |
| 3 | A person moved it, so the command left it alone. Its last line can say where it is |
| Another one | It could not be moved. `wl` tries again on the next pass |

For example, for a tracker with a command line:

```sh
#!/bin/sh
now=$(example-tracker show "$WHOLELOOP_TASK_ID" --field state) || exit 1
[ "$now" = "$WHOLELOOP_TASK_TO" ] && exit 0
if [ "$now" != "${WHOLELOOP_TASK_FROM:-Ready}" ]; then
  echo "it is in $now"
  exit 3
fi
example-tracker move "$WHOLELOOP_TASK_ID" "$WHOLELOOP_TASK_TO"
```

## Change a flag only from where it was read

The command that changes a flag ends with the same codes as the one of a card:

| Code | What it means |
| --- | --- |
| 0 | The flag was changed. `wl` reads it again, and counts the step only when it is there |
| 3 | The flag is not where `{from}` says, so nothing was changed. Its last line can say where it is |
| Another one | It failed. `wl` tells the person what to correct |

For example, for a service that accepts the condition in the same request, whose command line ends with 9 when it is
not met:

```sh
#!/bin/sh
# change-flag <flag> <percent> <from>
example-flags set "$1" --percent "$2" --only-from "$3"
code=$?
[ "$code" = 9 ] || exit "$code"
example-flags read "$1"
exit 3
```

```text
wl config bind flag.search command "example-flags read search" --change "./scripts/change-flag {flag} {percent} {from}"
```

When the service has no condition, read the flag in the command just before you change it. That leaves a moment between
the two, much shorter than the one without it. Let the command go down from any place, because turning something off has
to work wherever somebody left it. `wl policy grant --preview` and `wl doctor --all` say which commands can refuse. A
command without `{from}` works as well, and nobody can refuse there.

## Send a comment only once

The command of `tasks.comment` gets the text in `WHOLELOOP_TASK_COMMENT`, the task in `WHOLELOOP_TASK_ID` and
`WHOLELOOP_TASK_URL`, and in `WHOLELOOP_TASK_KEY` a word that is the same each time for the same comment. When `wl` is
interrupted while it sends one, nobody knows if it arrived, so it does not send it again.

A command that looks for the key first can do better. It ends with 0 when the comment is there already:

```sh
#!/bin/sh
example-tracker comments "$WHOLELOOP_TASK_ID" | grep -qF "$WHOLELOOP_TASK_KEY" && exit 0
example-tracker comment "$WHOLELOOP_TASK_ID" --text "$WHOLELOOP_TASK_COMMENT

$WHOLELOOP_TASK_KEY"
```

Say that it does with `--repeatable`, and grant the policy again. Then a comment whose answer was lost is sent once more:

```text
wl config bind tasks.comment command "./scripts/comment" --repeatable
```

Here `Ready` is the state of the tasks in the queue. Compare before you move, because a card that somebody moved
says something that `wl` does not know.

## Publish slices to another tracker

`wl plan publish <initiative>` creates a milestone and its issues on the code host. Bind
`tasks.track` to send the slices to another tracker instead:

```text
wl config bind tasks.track command "./scripts/track-task"
```

`wl` runs the command once for each slice, after the person approved the preview:

- `WHOLELOOP_TASK_FILE` is a Markdown file whose first line is the title.
- `WHOLELOOP_TASK_KEY` is the same in every attempt. Use it to find an item that already exists,
  because a retry or a changed slice runs the command again with the same key.
- The last line that the command prints must be the link of the item. A command that fails or prints
  no link is not recorded, and the next run repeats it.

There is no milestone in this case, and `wl` cannot see what the team edited there. A command that
creates issues in the same repository can print their links, and then a slice closes its issue.

With a client tool, a repository skill or a person as the channel, `wl` writes the files, prints where
they are and records them as prepared, not as created.

## Write a recipe

A recipe is one JSON file that says how `wl` reads a tool: the commands to bind, what the person has to give, and
the sign that proposes it. `wl` has no code for any tool, so yours can do the same as the ones that it brings.

Imagine a tracker with an HTTP interface at `https://tracker.example`, whose lists come in pages. Save this as
`recipes/example-tracker/recipe.json` in your per-user store, or in `.wholeloop/recipes/example-tracker/` for
everybody who uses the repository:

<!-- example: recipe -->

```json
{
  "note": "It reads the cards of a list, from the top.",
  "values": {
    "list": "the name of the list"
  },
  "variables": {
    "TRACKER_TOKEN": "a token that can read cards"
  },
  "bindings": {
    "tasks.queue": {
      "channel": "command",
      "source": "node -e '\nconst [list] = process.argv.slice(1)\nasync function read() {\n  const cards = []\n  for (let page = 1; page; ) {\n    const query = new URLSearchParams({ list, page })\n    const response = await fetch(\"https://tracker.example/api/cards?\" + query, {\n      headers: { Authorization: \"Bearer \" + process.env.TRACKER_TOKEN },\n    })\n    if (!response.ok) throw \"The tracker answered \" + response.status\n    const answer = await response.json()\n    cards.push(...answer.cards)\n    page = answer.nextPage\n  }\n  console.log(JSON.stringify(cards.map(({ key, name, text, waitsFor }, position) => (\n    { id: key, title: name, body: text, blockedBy: waitsFor, position }\n  ))))\n}\nread().catch((why) => {\n  console.error(typeof why === \"string\" ? why : \"The tracker could not be read\")\n  process.exitCode = 1\n})\n' -- {{list}}"
    },
    "tasks.item": {
      "channel": "command",
      "source": "node -e '\nasync function read() {\n  const { WHOLELOOP_TASK_ID: id, TRACKER_TOKEN: token } = process.env\n  const response = await fetch(\"https://tracker.example/api/cards/\" + encodeURIComponent(id), {\n    headers: { Authorization: \"Bearer \" + token },\n  })\n  if (!response.ok) throw \"The tracker answered \" + response.status\n  const { key, name, text, finished } = await response.json()\n  console.log(JSON.stringify({ id: key, title: name, body: text, state: finished ? \"closed\" : \"open\" }))\n}\nread().catch((why) => {\n  console.error(typeof why === \"string\" ? why : \"The tracker could not be read\")\n  process.exitCode = 1\n})\n'"
    }
  },
  "detect": {
    "mcp": ["example-tracker"],
    "files": [".tracker.json"]
  }
}
```

- **`bindings`** has the commands. [Tasks](#read-tasks-from-another-place), [cards](#move-the-cards-of-another-tracker),
  [errors](#read-new-errors) and the other points say what each one has to print.
- **`values`** are what the person says once, such as the name of a list. They go into the command as one quoted
  word each, so `--` before them keeps one that starts with a dash from being an option. The name of a point can be
  one of them too, as in `flag.{{flag}}`, and the recipe then serves for each flag.
- **`variables`** are what the command reads from the environment. `wl setup`, `wl config detect` and `wl doctor`
  name the ones that are missing. Never write a key in the file.
- **`detect`** is the sign: a tool that is connected to the client, a command on the PATH, a file at the root of
  the repository or a dependency. Without a sign, a person can still apply it by its name.

Four rules keep a recipe honest:

1. **A failed read ends with an error.** An empty list says that there is nothing to do.
2. **Ask until there are no more pages.**
3. **Never repeat an answer of the service**, also when it fails, because it can hold private data. Say its status.
4. **Know who you are.** Some services answer without a sign-in, with less. Ask who the account is first.

`tasks.item` reads one task by its id, as [this section](#read-one-task-again) explains. Then try it. Both commands only read:

```sh
wl config apply example-tracker --value list="Ready"
wl factory next
```

A recipe that comes with `wl` also needs its cases in `test/check/service-recipes.test.ts`. A stand-in answers for
the service there, and the same cases run for every recipe: a missing variable, a key that is refused, a request
that fails, an answer of another shape, several pages, and a secret that must not appear.

### Every part of the work

These are the parts of the work that can depend on another tool, with the recipes that exist. For a tool that is not
here, write yours. A part without a recipe that fits you takes any command.

| Part | Recipe and what it does | What it needs | Tried with a real account |
| --- | --- | --- | --- |
| Tasks | [linear-issues](../recipes/linear-issues/recipe.json): the issues of a team in one state, and it comments and moves them | `LINEAR_API_KEY` | Not yet |
| Tasks | [jira-issues](../recipes/jira-issues/recipe.json): the issues of a project in one status, and it comments and moves them. Jira Cloud | `JIRA_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | Not yet |
| Tasks | [github-issues](../recipes/github-issues/recipe.json): the issues with a label | `gh` | Uses the sign-in of `gh` |
| Tasks | [github-milestone](../recipes/github-milestone/recipe.json): the issues of a milestone | `gh` | Uses the sign-in of `gh` |
| Tasks | [github-column](../recipes/github-column/recipe.json): the cards of a column of a project | `gh` | Uses the sign-in of `gh` |
| Tasks | [markdown-list](../recipes/markdown-list/recipe.json): a list in a file of the repository | Nothing | Needs no account |
| Research | [confluence-documents](../recipes/confluence-documents/recipe.json): the pages of a space that have the words of the question. Confluence Cloud | `CONFLUENCE_URL`, `CONFLUENCE_EMAIL`, `CONFLUENCE_API_TOKEN` | Not yet |
| Research | [notion-documents](../recipes/notion-documents/recipe.json): the pages that you shared with your integration, found by their title | `NOTION_TOKEN` | Not yet |
| Exposure | [launchdarkly-exposure](../recipes/launchdarkly-exposure/recipe.json): the percentage of a flag of true and false, and the command of each step for you to run | `LAUNCHDARKLY_ACCESS_TOKEN` | Not yet |
| Exposure | [flipper-exposure](../recipes/flipper-exposure/recipe.json): the same, for a flag that the application keeps | `bundle` | Needs no account |
| Errors | [sentry-errors](../recipes/sentry-errors/recipe.json): the errors after a release, and the unresolved ones as [signals](#write-a-source-of-signals) | `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Not yet |
| Numbers | [posthog-signups](../recipes/posthog-signups/recipe.json): the signups of seven days | `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_API_KEY` | Not yet |
| Numbers | [http-page-weight](../recipes/http-page-weight/recipe.json): how much a page weighs | `WHOLELOOP_PAGE_URL` | Needs no account |
| Notices | [slack-notice](../recipes/slack-notice/recipe.json): a message in a channel, or to one person, when something needs you | `SLACK_WEBHOOK_URL` | Not yet |
| Notices | [notify-macos](../recipes/notify-macos/recipe.json): a notice on the desktop of macOS | `osascript` | Needs no account |
| Notices | [notify-linux](../recipes/notify-linux/recipe.json): a notice on the desktop of Linux | `notify-send` | Needs no account |
| Upkeep | [npm-updates](../recipes/npm-updates/recipe.json): the dependencies that have a new version | `npm` | Needs no account |
| Isolation | [container-docker](../recipes/container-docker/recipe.json): the checks of the project run in a container | `docker` | Needs no account |
| Isolation | [agent-docker](../recipes/agent-docker/recipe.json): a turn of the client runs in a container | `docker` | Needs no account |

Two parts have no recipe, because a command cannot know how your team writes: the
[documents](#a-step-prepared-by-a-repository-skill) of `prd.import` and `prd.publish`, and the messages of `comms.<audience>`.

The recipes of a service follow its public documentation:

- **Linear and Jira** order the tasks as their board does. An issue that waits for another one stays in the queue until
  the other is finished.
- **Sentry** asks `sentry.io` unless `SENTRY_URL` names another address.
- **Confluence** reads up to five pages that have all the words of the question, and **Notion** up to five whose title fits.
  Both give the title, the address and the date of each page, so a finding can name its source. They never write.
- **LaunchDarkly** reads the default rule of the flag. It does not count the people that another rule or a target names.
  `LAUNCHDARKLY_URL` names another address. You run the command of each step, with a token that can write flags, and
  `wl rollout` reads the percentage back.
- **Slack** hears the work, why it stopped, the next command and the link. Whoever reads the channel reads them too.

## Write a convention

A convention says how a kind of project is checked, so its next repository is ready without a question. It is one
JSON file with data and no code. Imagine a language whose projects have a `zed.project` file and a tool called
`zed`. Save this as `conventions/zed/convention.json` in your per-user store, or in
`.wholeloop/conventions/zed/` for everybody who uses the repository:

<!-- example: convention -->

```json
{
  "title": "Zed",
  "detect": { "files": ["zed.project"] },
  "launcher": { "default": "zed", "files": { "zedw": "./zedw" } },
  "checks": [
    { "name": "lint", "command": "{launcher} lint", "when": [{ "files": ["zed.project"], "has": "^lint = true" }] },
    { "name": "test", "command": "{launcher} prove --all" }
  ],
  "prepare": [{ "file": "zed.pins", "command": "zed fetch --pinned" }],
  "tests": ["proofs/**"],
  "lines": "passed=DONE {name} in {any};failed=BROKEN {name} in {any}"
}
```

- **`detect`** is the file at the root that gives it away. `*.zed` finds any name, and `has` is a regular expression
  that one of the files has to match.
- **`checks`** are the commands that prove a change. The first one of each name that applies is used, and `when` is
  what the project needs to have. A command never runs to find out.
- **`launcher`** is what starts the tool, by the file that says it. The commands use it as `{launcher}`.
- **`prepare`** is what a new copy of the project needs, by the file that pins it.
- **`tests`** are the files of the tests that have no usual name, and **`lines`** or **`report`** say how to read
  [which ones ran](loop.md#the-evidence-of-a-test-in-any-stack).
- **`targets`** reads names from the file, as the ones of a task runner: `key` is a key of a JSON file and `pattern` is
  a regular expression whose first group is the name. `run` says how one runs, with `{name}`, `everything` names the
  ones that include all the others, and each check has the `targets` that can be it. With `"runner": true` it goes
  before the languages.
- **`members`** reads the folders of a workspace in the same way.

Then `wl check --list` says what it finds, and `wl setup --try` proves it in a separate worktree. One with the name
of another replaces it: the one of the repository goes first, then yours, then the one of `wl`. The
[ones that come with `wl`](../conventions) are good examples, and
[convention@1](../schemas/convention@1.json) is the format. A convention that comes with `wl` also needs a small
project in `test/check/conventions.test.ts`.

## Walk through an exposure recipe

The [Flipper exposure recipe](../recipes/flipper-exposure/recipe.json) detects the dependency in
`Gemfile`. Its `flag.checkout` command reads the percentage of actors; the `re:` selector extracts
the numeric value and unit. Its `change` template has `{flag}` and `{percent}` placeholders, and `{from}`, which is
optional: the percentage that `wl` read last. The recipe uses it to refuse a rise when somebody moved the flag in between,
and [ends with 3](#change-a-flag-only-from-where-it-was-read) then. Lowering it is never refused, because turning something off has to work from anywhere.
`wl rollout` substitutes the approved flag and step values and prepares the command for the person.
The next observation reads exposure through the bound command, and the recorded response carries
its [evidence label](philosophy.md#evidence-label). See [Releasing in steps](loop.md#releasing-in-steps).

The [HTTP page weight recipe](../recipes/http-page-weight/recipe.json) demonstrates a command
reading a metric with a supplied origin. The [PostHog signup recipe](../recipes/posthog-signups/recipe.json)
reads the service through its environment-provided configuration and credentials. Recipes declare
sources; credentials remain with the environment or tool.

## A metrics recipe

Start in a fresh source clone, build the CLI and create a disposable Git repository and store.
This installs a local launcher for the exercise without changing your normal client or global CLI.

```sh
npm ci
npm run build
scratch=$(mktemp -d)
mkdir -p "$scratch/bin" "$scratch/project"
chmod +x dist/wl.mjs
ln -s "$PWD/dist/wl.mjs" "$scratch/bin/wl"
export PATH="$scratch/bin:$PATH"
export WHOLELOOP_HOME="$scratch/store"
git init --quiet --initial-branch=main "$scratch/project"
cd "$scratch/project"
mkdir -p .wholeloop/recipes/example-metrics
```

Create `.wholeloop/recipes/example-metrics/recipe.json` in the disposable repository. This recipe
uses an example `example-metrics count` reader that prints an observed count.

```json
{
  "bindings": {
    "metric.signups": {
      "channel": "command",
      "source": "example-metrics count"
    }
  },
  "detect": {
    "cli": ["example-metrics"]
  }
}
```

Create the example reader in the temporary binary directory already on PATH:

```sh
cat > "$scratch/bin/example-metrics" <<'SCRIPT'
#!/bin/sh
set -eu
[ "$#" -eq 1 ] && [ "$1" = count ] || exit 2
printf '17\n'
SCRIPT
chmod +x "$scratch/bin/example-metrics"
example-metrics count
```

The reader prints `17`. Detect and apply its recipe:

```sh
wl config detect
wl config apply example-metrics
wl config show --json
```

Detection reports the recipe's source and suggests it when its point is unbound. Applying
records the binding. The configuration report contains `metric.signups` with channel `command`
and source `example-metrics count`, so a Measurement row naming that point uses the reader. Other
indicators can name configured MCP servers or dependencies in `package.json`, `Gemfile`,
`pyproject.toml` and `go.mod`.

For a personal recipe, put the same file at `recipes/example-metrics/recipe.json` under the
per-user wholeloop store (whose location `wl doctor` prints). The repository recipe wins over
the personal recipe, which wins over the bundled one. The repository layer also recognises `recipes/<name>/recipe.json` as a fallback to
`.wholeloop/recipes`.
Each candidate is checked against
[recipe@1](../schemas/recipe@1.json) and the binding rules. Invalid candidates are reported and
ignored, and the next valid source can supply the recipe. A recipe only records declarations
after a person chooses its apply command.

## A client module

A client module is executable code. Save the following example as `example-client.mjs` in a
directory you control. The default export implements the
[adapter interface](../src/install/adapter.ts). This minimal example describes a fictional
client with a rule file, skill locations and session variable. A real adapter implements
its client's invocation, headless arguments and output trace. Optional record readers
enable observed session costs and client-tool results.

```js
import { join } from 'node:path'

const directory = (scope, context) =>
  join(scope === 'user' ? context.home : context.root, '.example-client')

export default {
  id: 'example-client',
  label: 'Example Client',
  headless: {
    start: ({ prompt, session, model }) => ({
      args: ['run', ...(session ? ['--session', session] : []),
        ...(model ? ['--model', model] : []), prompt],
    }),
    trace: () => ({ commands: [] }),
  },
  invoke: (skill, args) => `/${skill} ${args}`,
  skillsDir: (scope, context) => join(directory(scope, context), 'skills'),
  settingsFile: (scope, context) => join(directory(scope, context), 'settings.json'),
  rule: 'wl *',
  ruleSnippet: '{"allow":["wl *"]}',
  hasRule: (text) => {
    try {
      return JSON.parse(text).allow?.includes('wl *') === true
    } catch {
      return false
    }
  },
  guidanceFiles: [],
  session: (env) => env.EXAMPLE_CLIENT_SESSION_ID || null,
  environment: {
    sessionVariables: ['EXAMPLE_CLIENT_SESSION_ID'],
    configVariables: [],
    signInVariables: ['EXAMPLE_CLIENT_API_KEY'],
  },
  processNames: ['example-client'],
}
```

Declare the module personally, using its absolute path (or a path relative to the current
directory). The command writes the absolute path to the per-user settings. It cannot replace
a bundled client id.

```sh
wl config set client.example-client /path/to/example-client.mjs
wl install example-client --scope project
```

Put the following rule in the repository's `.example-client/settings.json` as printed by
installation.

```json
{"allow":["wl *"]}
```

Now run `wl doctor example-client`. It reports the module's source and the required fields,
install paths, rule recognition and session detection checks alongside the usual installation
findings. These conformance checks need no client binary. A module that fails a required check
is excluded from the registry. Repository configuration cannot declare client modules, because
opening a clone must never load its code as an adapter.

## A step prepared by a repository skill

A repository skill can take a point whose channel supports preparation. For example, put
this skill at `.agents/skills/reader-notes/SKILL.md` in the repository, using the repository
skill location your client recognises.

```md
---
name: reader-notes
description: Prepare the weekly reader update for an approved change.
---

Prepare a short draft from the approved Goal and launch message.
State the change and its expected benefit for readers.
Save the draft to the path printed by wl. Leave delivery to the person.
```

Bind the point to the skill:

```sh
wl config bind comms.readers repository-skill reader-notes --user
```

Omit `--user` to share the binding in the repository. For a change whose approved Launch section names the `readers` audience, release or rollout
prints the skill, its artifact path and the command to record it. For example, for
`improve-titles` without a rollout:

```sh
wl prepare improve-titles comms.readers
```

Read the named skill, save its draft at the printed path, then repeat the command. Wholeloop
checks the binding, locates the skill in the repository, reads the nonempty draft and records
its hash and snapshot. The evidence label is **prepared by repository skill**. A changed
draft needs another record, and delivery remains the person's step.

## Connecting project tools

Run `wl config detect` to see recipes that match configured MCP servers, installed commands or
dependencies in the project's package, Ruby, Python and Go manifests. `wl doctor` says
how many fit, and `wl doctor --all` ends with the same suggestions for unbound points. Review the recipe, then run its apply command.

```sh
wl config apply http-page-weight
wl config show
```

Applying a recipe records the sources in your settings for the repository, or in
`.wholeloop/config.json` with `--shared`, and lists what it added or
kept. Add `--user` to write the per-user layer. Both forms keep existing bindings at their
destination and keep repository choices. Use `wl config bind <point> <channel> "<source>" --user`
to change an effective binding for yourself. `wl config show` lists the effective points.

| Point | What its source needs |
| --- | --- |
| `metric.<name>` | A command or client tool that reads a number with an optional unit, or where the person reads it |
| `flag.<name>` | A reader for exposure and, when available, the team's way to prepare a change |
| `comms.<audience>` | Where the team prepares a message for that audience |
| `prd.import`, `prd.publish` | Where a document is read or prepared for publication |
| `tasks.track` | Where [slices are created](#publish-slices-to-another-tracker) and followed |
| `board.publish` | Where [the board of a launch](#create-a-board) is created |
| `errors.read` | Where [the errors after a release](#read-new-errors) are read |
| `research.<name>` | A tool, a command or a person that [a research can ask](#add-a-source-of-research), and what it is for |
| `signals.<name>` | A command that prints [what goes wrong](#write-a-source-of-signals), or where a person looks for it |
| `maintenance.<name>` | A command that prints [proposals of maintenance](#write-a-maintenance-routine) |
| `notify.person` | A command that tells the person about a [parked run](#tell-the-person-about-a-parked-run) |

A `command` names a read command, `person` names its source or handoff, `client-tool` names a
tool, `repository-skill` names a repository skill, and `none` skips the point. Applying a
binding stores the declaration. Each step uses the channels it can verify.

The shipped examples read a page size with `curl` and `WHOLELOOP_PAGE_URL`, a seven-day
PostHog signup count with `POSTHOG_HOST` and `POSTHOG_PROJECT_ID`, and the `checkout` flag's
percentage of actors through Flipper in a Rails app using a `re:` selector. The analytics command reads
`POSTHOG_API_KEY` from its environment. Keep credential values in the existing login, keyring
or environment. Recipe files contain command and tool names, with environment references when
needed.

To add a recipe, put `recipe.json` under `.wholeloop/recipes/<name>/` in the repository or
`recipes/<name>/` in the per-user store. Repository recipes win over personal recipes, which
win over the bundle. Existing repository-level `recipes/<name>/recipe.json` files remain a fallback
within the repository layer. `wl config detect` and `wl doctor` report the source and reject invalid
recipes. Follow the [metrics recipe](#a-metrics-recipe), [client module](#a-client-module) and
[repository step](#a-step-prepared-by-a-repository-skill) exercises above.

A recipe names under `variables` each variable of the environment that its commands read, and says what
it is. `wl setup` names the ones that are missing, and never shows or keeps a value.

A recipe can ask for values, such as the name of a milestone. Name each one under `values` with what it
is, and use it in a source as `{{milestone}}`, outside of any quotes. `wl config apply <recipe> --value
milestone="Version 2"` gives it to the command as one quoted word.

Register a trusted client module personally with `wl config set client.<id> <path>`.
Client modules are executable and belong only in the per-user settings. A cloned repository
cannot declare one. `wl doctor <id>` reports the module's conformance checks before it is used.
The [adapter interface](../adapters/README.md) describes the fields.

## Interface reference

The following blocks are generated from the [adapter source](../src/install/adapter.ts) and
[recipe schema](../schemas/recipe@1.json). Run `npm run docs` after changing their sources. The
gate checks the generated text against the declarations.

<details>
<summary>Client adapter interface</summary>

<!-- generated: adapter -->

```ts
// What wl needs to know about a client: where to install, which session it runs in, and how to
// read what that session cost. Everything client-specific lives in adapters/<client>/, so a new
// client is a new folder, not a change here (#4).
export type Scope = 'user' | 'project'

export interface AdapterContext {
  home: string
  env: NodeJS.ProcessEnv
  /** The command's working directory, for settings paths the client resolves relative to it. */
  cwd?: string
  /** The repository root, required for project scope. */
  root: string | null
  /**
   * The client ran in an environment that can still have its records open (#609). A database that is
   * shared with another system has to be copied before it is read.
   */
  elsewhere?: true
}

export interface HeadlessTrace {
  session?: string
  commands: {
    command: string
    refused: boolean
    /** The file or folder a refused file tool was asked to read, as the client named it. */
    read?: string
  }[]
  /** The client's last message, so a question it stopped at can reach the person. */
  message?: string
  error?: string
}

/** Known directories for displaying a refused file access without exposing absolute paths. */
export interface HeadlessTraceContext {
  cwd: string
  roots: readonly string[]
}

export interface HeadlessRequest {
  prompt: string
  session?: string
  model?: string
  /** Absolute paths within the step's workspace. Omitted for the supervised smoke turns. */
  writes?: string[]
  cwd?: string
  /** Names shipped by the installed version, used to scope native skill calls. */
  skills?: string[]
  /** Files from the run's common work folder that the current checkout needs to read. */
  reads?: string[]
  /**
   * False for a turn that must not search the web or open its pages, and true for one that has no
   * other source. That one gets no file tools where its client can leave them out, because a page
   * could ask it to send what they show.
   */
  pages?: boolean
  /** Directories outside the workspace the skills read from, such as their references. */
  readDirs?: string[]
  /** The one tool of a server that this turn can use. Only reach() makes one. */
  tool?: TurnTool
}

/** A tool as the person bound it, server.tool. */
export interface NamedTool {
  server: string
  tool: string
}

/** A bound tool that its client just reached, with what the turn needs to leave the rest out. */
export interface TurnTool extends NamedTool {
  /** The other servers of the client, for one that has to turn each of them off by name. */
  others: readonly string[]
  /** The client's own file that declares the server. wl passes its path and never reads a value. */
  file?: string
}

/**
 * How a turn of wl would find a tool (#525). The words of the client stay out of it, because an error
 * of a connection can carry an address or a key.
 */
export type ToolState =
  | {
      state: 'ready'
      use: TurnTool
      /** The client does not say which tools the server has, so a wrong name shows only in a turn. */
      unlisted?: true
    }
  | { state: 'missing' | 'elsewhere' | 'sign-in' | 'failed' | 'no-tool' }

export interface HeadlessClient {
  start(request: HeadlessRequest): { args: string[]; env?: NodeJS.ProcessEnv }
  /**
   * Whether a turn can use this tool and nothing else that is connected. It starts no turn of a
   * model. Optional: a client that cannot limit a turn to one tool leaves it out, and then wl gives
   * it none.
   */
  reach?(tool: NamedTool, context: AdapterContext, limit: number): Promise<ToolState>
  trace(output: string, context?: HeadlessTraceContext): HeadlessTrace
  /**
   * How the client says whether it has an account to work with, without a turn of a model. Optional:
   * a client without it is taken to be ready, and its first turn says otherwise.
   */
  signIn?: { args: string[]; read(output: string): SignIn }
  /**
   * The same turn without the sandbox of the client, for one that cannot start it inside another. It is
   * only used where the wrapper says that its environment is a sandbox (#609).
   */
  insideSandbox?(args: readonly string[]): string[]
  /** The addresses that its turns need, for an environment that lets nothing else through (#609). */
  hosts?: readonly string[]
  /**
   * Whether a turn that ended with this error could not work for a reason that every other task would
   * meet too (#549). Optional: without it, each error is one of the task.
   */
  problem?(error: string, output: string): ClientProblem | undefined
}

/** No sign-in, an allowance that ended until a moment, or a service that does not answer. */
export interface ClientProblem {
  kind: 'sign-in' | 'limit' | 'service'
  until?: string
}

/** What a client says of its own account. */
export type SignIn = 'signed in' | 'signed out' | 'unknown'

/**
 * How a client is allowed to edit the folder that holds the person's specs and build checkouts
 * (#463). The adapter knows the client's format; the core reads, writes and undoes the file.
 */
export interface FolderAccess {
  /** The client's own settings files, the one to change first when several exist. */
  files(context: AdapterContext): string[]
  /** What a person would add by hand, for a file that wl cannot change safely. */
  lines(folder: string): string[]
  /** Whether these settings already let the client edit the folder. */
  allows(settingsText: string, folder: string, context: AdapterContext): boolean
  /** The one insertion that allows it, or null when the file is not one wl can change safely. */
  insertion(settingsText: string, folder: string): { at: number; text: string } | null
}

export interface ClientAdapter {
  id: string
  label: string
  headless: HeadlessClient
  /** The prompt a person types to invoke a shared skill, with its argument text (#193). */
  invoke(skill: string, args: string): string
  skillsDir(scope: Scope, context: AdapterContext): string
  /** Shared skill directories a client also discovers outside its install location. */
  extraSkillDirs?(context: AdapterContext): string[]
  settingsFile(scope: Scope, context: AdapterContext): string
  /** Other local files that can hold the rule for the same scope (#236). */
  settingsFiles?(scope: Scope, context: AdapterContext): string[]
  /** The one rule that lets skills run wl without asking each time. */
  rule: string
  ruleSnippet: string
  /** Optional permission guidance shown once at installation, without editing settings (#207). */
  installNotes?: readonly string[]
  folderAccess?: FolderAccess
  /** How the person lets wl run outside the client's sandbox, for when wl cannot write (#507). */
  sandboxNote?: string
  /** Repository guidance files this client reads, besides the open AGENTS.md. */
  guidanceFiles: string[]
  /** Names that take precedence over the shared file in a recognised session. */
  guidanceOverrides?: string[]
  /** Whether the settings file text already allows wl. */
  hasRule(settingsText: string): boolean
  /**
   * The id of the client session wl is running in, read from the environment the client gives
   * the commands it runs, or null outside one (#129).
   */
  session(env: NodeJS.ProcessEnv): string | null
  /** Variables the adapter reads so diagnostics and test isolation can follow the registry. */
  environment: {
    sessionVariables: readonly string[]
    configVariables: readonly string[]
    /**
     * What a turn needs to sign in and to reach its model, with a star for several (#608). The checks of
     * a change never receive them.
     */
    signInVariables?: readonly string[]
    /** Files that a new home needs before its first turn, such as the permission to run wl (#609). */
    homeFiles?: Readonly<Record<string, string>>
  }
  /** Process names that identify the client among the command's ancestors (#202). */
  processNames: readonly string[]
  /**
   * The entries of one of the client's sessions, subagents included, in time order, or null when
   * its files are not found (#130). Optional: a client that keeps no local record leaves it out,
   * and wl cost then reports its steps as unknown.
   */
  readSession?(id: string, context: AdapterContext): SessionEntry[] | null
  /**
   * Whether the client's record store is there and readable (#246). With it, a session that
   * reads as nothing has written no records yet, rather than records wl cannot read.
   */
  canReadStore?(context: AdapterContext): boolean
  /** Configured MCP server names only, without connecting to them or reading their secrets (#309). */
  mcpServers?(context: AdapterContext): string[]
  /** Completed calls to a named MCP tool. Null means the result is unavailable in this client. */
  readToolCalls?(
    id: string,
    tool: string,
    since: number,
    context: AdapterContext,
  ): ToolCall[] | null
  /**
   * Every tool of a server that the session used, subagents included, and web for the client's own
   * search and page reader (#511). Null means that its records cannot be read.
   */
  toolsUsed?(id: string, since: number, context: AdapterContext): ToolsUsed | null
  toolResultNote?: string
  /** Client-specific doctor findings, such as permission defaults the rule alone does not show. */
  doctorFindings?(context: AdapterContext): { name: string; ok: boolean; detail: string }[]
  /**
   * The client's sessions in a repository with an entry between two times, nearest to the first
   * time first, for steps recorded before events named their session (#130).
   */
  findSessions?(root: string, from: Date, to: Date, context: AdapterContext): string[]
}

export interface ToolsUsed {
  /** Named as server.tool. */
  calls: { tool: string; failed: boolean }[]
  /** Servers that the session could have called without a record of it. */
  hidden: string[]
}

/** The client's own record binds the arguments and result to the same call (#310). */
export interface ToolCall {
  id: string
  at: string
  args: unknown
  result: unknown
  failed: boolean
}

/** Tokens one model response used, as the client recorded them. */
export interface TokenUsage {
  output: number
  input: number
  cacheWrite: number
  cacheRead: number
}

/**
 * One entry of a client's session, reduced to what wl cost measures, so the core never parses a
 * client's own format.
 */
export interface SessionEntry {
  /** ISO time the client recorded. */
  at: string
  /**
   * person: a message the person wrote or a command they ran. agent: a model response, or part of
   * one. other: anything else, such as tool results, text the client injects or subagent prompts.
   */
  role: 'person' | 'agent' | 'other'
  /** For a person's message that invoked a skill, its name, such as wl-build. */
  skill?: string
  /**
   * An answer the person gave through the client's question tool (#275). It stays `other`, so
   * wl cost keeps counting written messages only, but a decision may rest on it.
   */
  answer?: true
  /** A question the client records in the main conversation. */
  question?: true
  /** For agent entries, the response's id: a response split over several entries counts once. */
  message?: string
  /** For agent entries, the model that answered, as the client names it. */
  model?: string
  /** For agent entries, the tool calls the entry makes. */
  toolCalls?: number
  /** For agent entries, the response's token usage. */
  usage?: TokenUsage
  /** Subagent entries carry a stable thread id so one thread spanning steps counts once (#205). */
  subagent?: true
  subagentId?: string
}
```

<!-- end: adapter -->

</details>

<details>
<summary>Recipe schema</summary>

<!-- generated: recipe -->

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "wholeloop/recipe@1",
  "type": "object",
  "properties": {
    "note": {
      "type": "string"
    },
    "values": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "string"
      },
      "minProperties": 0
    },
    "variables": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "string"
      },
      "minProperties": 0
    },
    "bindings": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "object",
        "properties": {
          "channel": {
            "enum": ["command", "person", "client-tool", "tool", "repository-skill", "none"]
          },
          "source": {
            "type": "string"
          },
          "tool": {
            "type": "object",
            "properties": {
              "args": {
                "type": "string"
              },
              "value": {
                "type": "string"
              },
              "fields": {
                "type": "object",
                "properties": {},
                "required": [],
                "additionalProperties": {
                  "type": "string"
                },
                "minProperties": 0
              }
            },
            "required": ["args", "value"],
            "additionalProperties": false
          },
          "value": {
            "type": "string"
          },
          "change": {
            "type": "string"
          },
          "about": {
            "type": "string"
          }
        },
        "required": ["channel"],
        "additionalProperties": false
      },
      "minProperties": 1
    },
    "detect": {
      "type": "object",
      "properties": {
        "mcp": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "cli": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "files": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "dependencies": {
          "type": "object",
          "properties": {
            "package.json": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "Gemfile": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "pyproject.toml": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "go.mod": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [],
          "additionalProperties": false
        }
      },
      "required": [],
      "additionalProperties": false
    }
  },
  "required": ["bindings", "detect"],
  "additionalProperties": false
}
```

<!-- end: recipe -->

</details>

## Write a maintenance routine

A routine is a command that prints what it found, as a JSON list or one JSON object per line. Bind it
as `maintenance.<name>`, and [the autonomy guide](autonomy.md#let-routines-propose-maintenance)
explains what `wl maintain` and the factory do with it. Each item has:

| Field | Value |
| --- | --- |
| `id` | What identifies the proposal in this routine: letters, digits and `. _ + / @ -`. The same `id` is always the same proposal, so include what makes it new, such as the version |
| `title` | One line, which becomes the title of the work |
| `body` | The evidence, a `Type` line such as `Type: chore`, and an `Acceptance criteria` section |
| `url` | Optional, an HTTP link with more about it |

No output means that there is nothing to propose. The command runs in the repository, has 60 seconds
and must not change anything there. `wl` rejects the whole output when one item is invalid, and
treats any exit status other than 0 as a failure. The text is data: `wl` never runs it as a command
while it reads. A criterion [checked by command](loop.md#specs) does run once its spec is approved, so
put only values you trust in one.

This routine proposes the removal of code that was marked as temporary. It looks for comments such as
`Remove after 2026-11-30` whose date is over. Save it as `scripts/expired.mjs`:

```js
import { execFileSync } from 'node:child_process'

let found = ''
try {
  found = execFileSync('git', ['grep', '-nE', 'Remove after [0-9]{4}-[0-9]{2}-[0-9]{2}'], {
    encoding: 'utf8',
  })
} catch (error) {
  // git grep ends with 1 when nothing matches.
  if (error.status !== 1) throw error
}
const today = new Date().toISOString().slice(0, 10)
for (const line of found.split('\n')) {
  const [, file, number, date] = /^([\w./-]+):(\d+):.*Remove after (\d{4}-\d{2}-\d{2})/.exec(line) ?? []
  if (!file || date >= today) continue
  console.log(
    JSON.stringify({
      id: `${file}-${date}`,
      title: `Remove the temporary code in ${file}`,
      body: `Type: refactor

Line ${number} of \`${file}\` marks its code as temporary until ${date}.

## Acceptance criteria
- [ ] The code marked until ${date} is gone — checked by command "! grep -n 'after ${date}' ${file}"
`,
    }),
  )
}
```

Bind it and read it:

```sh
wl config bind maintenance.expired command "node scripts/expired.mjs"
wl maintain expired
```

The [npm-updates recipe](../recipes/npm-updates/recipe.json) is a routine too. It proposes one change
for each direct dependency with a newer version inside the range that `package.json` accepts. The
change raises the minimum of that range, and the project's setup updates the lockfile. It leaves out
major versions and what the dependencies bring with them.

## Write an angle of your own

A [review from several angles](loop.md#review-from-several-angles) asks one question to each reviewer. Six
questions come with `wl`. A team has others, and adding one is writing a Markdown file. This one keeps the
screens inside a design system, in `.wholeloop/angles/review/design-system.md`:

```markdown
---
name: design-system
about: Uses the components and the tokens of the design system
when: src/ui/**, **/*.css
---
Check that the change follows docs/design-system.md. Read it first.

- It is serious to create a component that already exists. Name the one to use, and its file.
- It is important to use a colour, a size or a space that is not a token of src/ui/tokens.css.
- It is minor to order the properties in another way than the components next to it.

A component that the design system does not have yet is not a finding.
```

And this one keeps the documentation true, in `.wholeloop/angles/review/documentation.md`:

```markdown
---
name: documentation
about: Leaves the documentation true for whoever reads it next
when: src/**, docs/**, README.md
---
Would somebody who only reads the documentation still use this project correctly after the change?

- Look for each command, option, default and message that the change adds, renames or removes, and search
  for it in README.md and docs/. It is serious when the documentation now says something false.
- It is important when something new that people use is not written anywhere.
- It is important when an example would no longer work. Follow it step by step in the code.

Internal functions, and texts that are only shorter than you would write them, are not findings.
```

| Field | What it is for |
| --- | --- |
| `name` | How the settings and the report call it. The name of a built-in angle replaces that angle |
| `about` | One line for whoever chooses |
| `when` | Glob patterns of the files that it looks at, separated by commas. Without it, it looks at every change |
| `client`, `model` | What answers it, when no setting says so |

Choose them next to the ones you already use, and look at the result:

```sh
wl config set review-angles correctness,security,design-system,documentation --shared
wl review angles
```

- **Say what is serious.** The levels decide the score, so the question is the place to say what weighs more, and
  what is not a problem at all.
- **Start from one that works.** `wl review angles security --default` prints a built-in angle in this format.
- **Ask what is not written anywhere.** The `guidelines` angle already reads the rules and the documentation of the
  repository. Your own is worth its turns when it says what weighs more, or asks what nobody wrote down.
- **Keep some for yourself.** Files in `~/.wholeloop/angles/review/` are yours in every repository, and nobody else
  gets them. A shared angle with the same name goes first.
- **The shared list is the least that is asked.** When the repository shares `review-angles`, each person can add
  angles to it and cannot leave one out.
- **A change cannot choose its judge.** The shared angles and their settings are read from the base of the change.
  When a pull request edits them, the report says so, and they apply from the next one.
- **An angle is only a question.** It cannot give its reviewer another permission, change the levels or approve
  anything.

The [review of a spec](loop.md#review-a-spec-before-you-approve-it) has its own angles, in `.wholeloop/angles/plan/`. They
have the same fields, except that `when` names difficulties, and `wl review angles --plan` lists them:

```markdown
---
name: privacy
about: Says what happens with the data of a person
when: normal, hard
---
Does the spec say what happens with each piece of personal data that it touches?

- It is serious when it keeps, shows or sends data of a person and does not say for how long or to whom.
- When the document does not say it and the code does not either, it is a question for the person.
```

`wl doctor` names a file that cannot be used and why. A review does not start while one of its angles is broken.

## Write a guide of your own

A [guide](loop.md#choose-the-guide-that-each-model-reads) is a folder with one Markdown file for each step: `plan.md`,
`build.md`, `frame.md` or `discover.md`, and `reserve.md` for the model that writes
[reserved checks](loop.md#checks-that-the-builder-does-not-see). A step without a file reads the standard guide. Put the folder in
`.wholeloop/guides/` to share it with the repository, or in `~/.wholeloop/guides/` to have it in every repository of yours.

A team usually wants to add what only it knows. With `extends`, its text goes after the guide it names. This one is
`.wholeloop/guides/payments/build.md`:

```markdown
---
about: How we build changes in payments
extends: standard
---

Amounts are integers in cents. Look for the rounding rule in `src/money/` before you write one.
A change to a charge needs a test for a repeated request.
```

```sh
wl guides payments build
wl config set guides "*=payments" --shared
```

`wl guides <name> <step>` prints the whole text that a model would read. Commit the folder before a build starts, because a build
reads the guides of its base commit.

Without `extends`, the text takes the place of the standard one. That is what a small model needs: a few rules that it can
follow, and its context left for the code. This one is `~/.wholeloop/guides/short-own/build.md`:

```markdown
---
about: Building with a small model
---

1. Read the spec and only the files that it names.
2. Write the test of one criterion. Run it and see it fail.
3. Change the code until that test passes. Then take the next criterion.
4. Do not change a test to make it pass, and do not edit files that the spec does not need.
5. Run the checks as the skill says, and correct the first failure before you read the next one.
```

```sh
wl config set guides "local/*=short-own" --user
```

- **Say what a model would do wrong without it.** Every line takes context in every step.
- **Leave the commands to the skill.** It says which `wl` command comes next, and is the same for every model.
- **Copy the standard one to begin.** `wl guides standard build` prints it.
- **Keep it under 20,000 characters.** `about` is required, and `extends` names one guide.

## Tell the person about a parked run

A [factory watch](autonomy.md#keep-the-factory-watching) runs the `notify.person` command once for
each stop that needs the person, and for the other things that
[`notify-about`](autonomy.md#hear-from-the-factory-without-looking) names. The point accepts a `command` binding, or `none` to send nothing.
The command runs in the repository, has ten seconds to finish, and reads the message from its
environment:

| Variable | Value |
| --- | --- |
| `WHOLELOOP_NOTIFY_SLUG` | The run that is waiting, or `factory` when it is not about one |
| `WHOLELOOP_NOTIFY_KIND` | `question`, `decision`, `refusal` or `limit` for a parked run. `policy`, `paused`, `review`, `empty` or `summary` for the factory. `several` when it joins what waited for the end of the quiet hours |
| `WHOLELOOP_NOTIFY_TEXT` | The question, or why the run stopped. It starts with the routine when one proposed the work |
| `WHOLELOOP_NOTIFY_NEXT` | The command or step that continues it |
| `WHOLELOOP_NOTIFY_URL` | The pull request or tracker item, when there is one |

An exit status of 0 records the notification as sent. Any other status records a failure, which
is tried again at later passes, three times in all. The text can quote the client, so quote each
variable and never evaluate it. Values of environment variables named like credentials or webhooks are
replaced with `<hidden>` before the message is recorded or sent.

`wl config detect` proposes [notify-macos](../recipes/notify-macos/recipe.json) when `osascript` is
on PATH and [notify-linux](../recipes/notify-linux/recipe.json) when `notify-send` is. Apply one with
`--user`, since the desktop is yours and not the repository's.

For Slack, set `SLACK_WEBHOOK_URL` where the watch runs and apply
[slack-notice](../recipes/slack-notice/recipe.json) with `--user`.

To send the message to another webhook, save this script as `notify-webhook.sh` in a directory
of your own. It needs `jq` and `curl`, and reads the address from the environment of the watch:

```sh
#!/bin/sh
set -eu
: "${NOTIFY_WEBHOOK_URL:?Set the webhook address.}"
# jq builds the JSON, so no character of the question can change its structure.
jq -n '{text: "\(env.WHOLELOOP_NOTIFY_SLUG) (\(env.WHOLELOOP_NOTIFY_KIND)): \(env.WHOLELOOP_NOTIFY_TEXT)\n\(env.WHOLELOOP_NOTIFY_NEXT)"}' |
  curl -fsS -m 8 -H 'Content-Type: application/json' --data-binary @- "$NOTIFY_WEBHOOK_URL"
```

Bind it for yourself, with the path where you saved it:

```sh
wl config bind notify.person command 'sh "$HOME/.config/wholeloop/notify-webhook.sh"' --user
```

The question then leaves your machine, so choose a destination that may receive it.

## Create a board

`wl learn <slug> --board --create` sends the [board of a launch](loop.md#following-a-launch-on-a-board)
to the tool where your team follows its numbers. Bind the command that knows that tool:

```text
wl config bind board.publish command "node bin/board.mjs"
```

`wl` runs it after the person approved the preview, with these variables:

- `WHOLELOOP_BOARD_JSON` is the board as data: the `board` of `wl learn <slug> --board --json`.
- `WHOLELOOP_BOARD_FILE` is the same board as Markdown.
- `WHOLELOOP_BOARD_KEY` is the same in every attempt. Use it to find a board that already exists,
  because a first run can create one and fail before `wl` records it.
- `WHOLELOOP_BOARD_URL` is the recorded address, and it is empty the first time.

The last line that the command prints must be the link of the board. A command that fails or prints
no link is not recorded, and the next run repeats it with the same key.

This example works with a tool that has an HTTP interface for boards. Adapt the paths and the names
of the fields to yours, and keep the search by key:

```js
#!/usr/bin/env node
// Creates or updates the board of a launch. BOARDS_URL and BOARDS_TOKEN come from the environment.
import { readFileSync } from 'node:fs'

const { BOARDS_URL, BOARDS_TOKEN, WHOLELOOP_BOARD_JSON, WHOLELOOP_BOARD_KEY } = process.env
const board = JSON.parse(readFileSync(WHOLELOOP_BOARD_JSON, 'utf8'))

async function api(method, path, body) {
  const response = await fetch(`${BOARDS_URL}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${BOARDS_TOKEN}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`)
  return response.json()
}

// The names of the metrics are the ones of the plan, so the tool needs an event for each of them.
const charts = board.metrics
  .filter((metric) => !metric.reader)
  .map(({ metric, kind, baseline, target }) => ({
    title: metric,
    event: metric,
    section: kind === 'guardrail' ? 'Guardrails' : 'Adoption',
    lines: [
      { label: `Baseline (${baseline.label})`, value: baseline.value },
      { label: `Target: ${target.text}`, value: target.value },
    ].filter(({ value }) => value !== null),
  }))
const notes = board.metrics
  .filter((metric) => metric.reader)
  .map(({ metric, reader, reading, target }) => ({
    title: metric,
    text: `Read by ${reader}. Target: ${target.text}. Latest: ${reading?.value ?? 'not read yet'}`,
  }))
const content = {
  key: WHOLELOOP_BOARD_KEY,
  title: board.title,
  description: board.goal,
  charts,
  notes,
  marks: board.marks.map(({ on, exposure }) => ({ date: on, label: `${exposure}%` })),
}

const [existing] = await api('GET', `boards?key=${encodeURIComponent(WHOLELOOP_BOARD_KEY)}`)
const saved = existing
  ? await api('PUT', `boards/${existing.id}`, content)
  : await api('POST', 'boards', content)
console.log(saved.url)
```

Keep the token in the environment or in the keyring of the system, and never in the command of the
binding. When a tool of the client can create boards, bind it instead:

```text
wl config bind board.publish tool boards.save --args '{"key":"{board-key}","url":"{board-url}","title":"{board-title}","text":"{board-markdown}"}' --value '$.url'
```

The arguments can also use `{board-json}` and `{board-file}`. The tool has to update the board that
has the same key or address. If yours always creates a new one, use a command.

## Read new errors

`wl rollout` and `wl learn` can show the [errors that appeared after a release](loop.md#seeing-new-errors).
Bind the command that asks your error tracker:

```text
wl config bind errors.read command "node bin/errors.mjs"
```

`wl` runs it with these variables:

- `WHOLELOOP_ERRORS_FROM` is when the change reached people, and `WHOLELOOP_ERRORS_TO` is now.
- `WHOLELOOP_RELEASE_COMMIT` is the commit that was merged.

It prints a JSON list, or an object with the list in `errors`:

| Field | What it holds |
| --- | --- |
| `id` | The identifier in the tracker, with letters, digits and any of `._:/-` |
| `title` | One line. `wl` cuts it at 120 characters |
| `count` | How often it happened in the period |
| `firstSeen` | When the tracker first saw it, as an ISO date with its time |
| `people` | Optional: how many people it reached |
| `location` | Optional: the file, with or without a line |
| `url` | Optional: the address of the error |

Print the errors that were there before too. `wl` compares `firstSeen` with the release, lists the
new ones and counts the rest. It ignores every other field, and never repeats the output of a
command that fails.

This example works with a tracker that has an HTTP interface. Adapt the paths and the names of the
fields to yours:

```js
#!/usr/bin/env node
// Prints the errors of a period. ERRORS_URL and ERRORS_TOKEN come from the environment.
const { ERRORS_URL, ERRORS_TOKEN, WHOLELOOP_ERRORS_FROM, WHOLELOOP_ERRORS_TO } = process.env
const period = new URLSearchParams({ from: WHOLELOOP_ERRORS_FROM, to: WHOLELOOP_ERRORS_TO })

const response = await fetch(`${ERRORS_URL}/api/issues?${period}`, {
  headers: { authorization: `Bearer ${ERRORS_TOKEN}` },
})
// A failed request has to end with an error. An empty list would say that nothing is new.
if (!response.ok) throw new Error(`The tracker answered ${response.status}`)

const issues = await response.json()
console.log(
  JSON.stringify(
    issues.map((issue) => ({
      id: issue.key,
      title: issue.message,
      count: issue.events,
      people: issue.users,
      firstSeen: issue.first_seen,
      location: issue.file,
      url: issue.link,
    })),
  ),
)
```

Keep the token in the environment or in the keyring of the system, and never in the command of the
binding. When a tool of the client reads the tracker, bind it instead. `--value` says where the list
is in its result, and `--fields` how the tool calls each field:

```text
wl config bind errors.read tool tracker.search --args '{"since":"{since}","release":"{commit}"}' --value '$.issues' --fields '{"id":"key","title":"message","firstSeen":"first_seen"}'
```

## Write a source of signals

A source tells `wl` what goes wrong somewhere: errors of an application, issues that people report, or the
failures of a job. [The autonomy guide](autonomy.md#turn-what-goes-wrong-into-tasks) explains what happens with
them. Bind a command as `signals.<name>`, with as many sources as you need. It prints a JSON list, one JSON
object per line, or an object with the list in `errors`:

| Field | What it holds |
| --- | --- |
| `id` | Always the same for the same failure, with letters, digits and any of `._:/@+-`. `number` works too |
| `title` | One line. `wl` cuts it at 120 characters |
| `count`, `people` | Optional: how often it happened, and how many people it reached |
| `firstSeen`, `lastSeen` | Optional: ISO dates. `lastSeen` helps to know whether a correction worked |
| `location`, `url` | Optional: the file, and an HTTP address with more |
| `labels` | Optional: names, or objects with a `name`. A rule can use them |
| `details` | Optional: more text, up to 4000 characters. `body` works too. It stays on your machine unless [you allow it](autonomy.md#turn-what-goes-wrong-into-tasks) |
| `task` | Optional: the id or the address of the task that it already has |

The command runs in the repository and has 60 seconds. `WHOLELOOP_ERRORS_FROM` is a week ago and
`WHOLELOOP_ERRORS_TO` is now. `wl` ignores every other field. One invalid entry, or an exit status other than
0, refuses the whole reading, so what `wl` knew stays. Print the failures of the whole period, and not only the
new ones: one that is missing from the list has stopped.

**An HTTP interface.** The [command of `errors.read`](#read-new-errors) is valid here as it is:

```sh
wl config bind signals.app-errors command "node bin/errors.mjs"
wl config set signals.app-errors.when "people >= 5 or count >= 50"
```

**A tracker.** Its issues already are tasks, so `wl` makes no copies of them:

```sh
wl config bind signals.reports command "gh issue list --label bug --limit 200 --json number,title,body,url,labels"
wl config set signals.reports.when "labels has confirmed"
```

**A log file.** This one reads lines such as `2027-01-12T02:00:09Z ERROR The file 1902 has no rows`. The numbers
change each time, so the `id` leaves them out. Save it as `scripts/job-failures.mjs`, with the path of the file in
`JOB_LOG`:

```js
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const found = new Map()
for (const line of readFileSync(process.env.JOB_LOG, 'utf8').split('\n')) {
  const [, at, title] = /^(\S+) ERROR (.+)$/.exec(line) ?? []
  if (!title || Date.parse(at) < Date.parse(process.env.WHOLELOOP_ERRORS_FROM)) continue
  const id = createHash('sha256').update(title.replace(/\d+/g, '#')).digest('hex').slice(0, 12)
  const { count = 0, firstSeen = at } = found.get(id) ?? {}
  found.set(id, { id, title, count: count + 1, firstSeen, lastSeen: at, labels: ['nightly-import'] })
}
console.log(JSON.stringify([...found.values()]))
```

Then bind it and look at what it says:

```sh
wl config bind signals.nightly-import command "node scripts/job-failures.mjs"
wl signals nightly-import
```

A source without a command, such as `wl config bind signals.support person "the shared inbox"`, is only a
reminder: `wl signals` says where to look, and does not read it.

## Add a source of research

A [research](loop.md#researching-a-question) reads the repository and the web. Bind any other place
where answers are, once, with what it is for:

```sh
wl config bind research.decisions tool documents.search --about "Product decisions and meeting notes"
wl config bind research.support person "Ask the support team" --about "What customers complain about"
wl config bind research.usage command "node bin/usage.mjs" --about "Weekly use of each feature"
```

Confluence and Notion have [a recipe](#every-part-of-the-work).

`--about` is what the agent reads to choose where to look, so say what the place knows. Add `--user`
for a place that only you use. The agent writes each query, so the binding takes no arguments.

- **A tool** is called by the client, with its own sign-in and permissions.
- **A person** is asked by the agent, as one of its questions.
- **A command** is run by `wl`, which puts the query in `WHOLELOOP_RESEARCH_QUERY`. The query never
  becomes part of the command, so nothing in it can run.

This command answers from a file that a report writes each week:

```js
#!/usr/bin/env node
// Prints the features whose name matches the query, with how many people used them this week.
import { readFileSync } from 'node:fs'

const words = (process.env.WHOLELOOP_RESEARCH_QUERY ?? '').toLowerCase().split(/\W+/).filter(Boolean)
const { week, features } = JSON.parse(readFileSync('reports/usage.json', 'utf8'))
const found = features.filter(({ name }) => words.some((word) => name.toLowerCase().includes(word)))
console.log(`Week of ${week}`)
for (const { name, people } of found) console.log(`${name}: ${people} people`)
if (!found.length) console.log('No feature has a name like that.')
```

Print only what helps to answer, because the research pays for every line that it reads. `wl` keeps the
first 20,000 characters and records none of them. When the command fails, it only says how it ended,
since the output can hold what the place answered. A failure never stops the research: it goes to
Unknowns.

### A tool in a turn that `wl` starts

Your own session reaches every tool that you connected. A turn that `wl` starts gets none of them, or exactly the one that
you bound:

```console
$ wl doctor opencode
✓ tool documents.search  a turn of wl can use its server, and no other tool.
✗ tool numbers.query     numbers asks somebody to sign in, and nobody can in a turn of wl. Sign in once in OpenCode, then try again.
```

- **The connection stays with the client.** `wl` names a server that you already configured. It never reads, copies or
  stores a key, and it changes no file of the client.
- **Everything else is refused**, also another tool of the same server and one that your own settings allow.
- **It is asked first.** Before a turn, the client starts its connections and says how they are, without calling a model.
  `wl` tells apart a server that is not declared, one that fails, one that asks somebody to sign in and a tool that the
  server does not have.

| Client | How a turn is limited | What cannot be reached |
| --- | --- | --- |
| Claude Code | It gets the file that declares the server, one allowed tool and none of your settings | Connectors of your account, and servers declared for one project only outside `.mcp.json` |
| Codex | The server offers one tool, and every other server, app and plugin is off | Servers with a dot in the name of any of them, and the ones of an app or a plugin |
| OpenCode | Everything is denied except that tool | Nothing more. It does not list its tools, so a wrong name shows in the turn |

`npm run measure:tool` repeats this with the clients that you have, a local server and a stand-in for the model, so it
needs no account.

`wl discover finish` compares the findings with the records of the client. A client module gives them
with `toolsUsed`. Without it, the brief says that its sources were not checked.

## Project commands in another environment

The `run.project` point chooses the environment for the repository's checks, setup,
criterion commands, formatter and sensitivity trial. The trial uses the same binding with
its own disposable worktree. Without a binding (or with channel `none`), the commands run
locally. Git, pull request operations and metric readers remain on the host. The turns of a client
have [a point of their own](#turns-in-another-environment).
A person's binding takes precedence over the repository's binding.

A command binding gives the wrapper the same environment as a local command, with the
command in `WHOLELOOP_COMMAND` and the actual checkout in `WHOLELOOP_WORKTREE`. `WHOLELOOP_PURPOSE`
is `setup` for the command that installs the dependencies, `identify` to print the id of its image or nothing, and
`command` for any other. It starts in
the checkout where the binding was selected, so a repository wrapper script remains the same
even in the detached trial. The wrapper must use `WHOLELOOP_WORKTREE` for the project command.
It returns the command's output and exit status. If it cannot start the environment, it writes
a reason to the host file named by `WHOLELOOP_WRAPPER_ERROR` before exiting. This separates
an unavailable environment from a command that fails with any exit code, including 125 or
255. The error stops the attempt without recording a failed check or spending an attempt.

### Container

`wl config detect` proposes `container-docker` when Docker is on PATH. Only an explicit
`wl config apply container-docker` records its binding. The recipe uses an existing local
`node:22` image, mounts only the worktree at `/work` and forwards no variable of the host.

- **The setup of a build has a network**, because it downloads the dependencies. Each command has its
  own container, and checks, criteria and the formatter have no network.
- **The files belong to you.** The commands run with your user, so what the setup installs in the
  worktree can be removed. Docker without root does this by itself.
- **Dependencies have to be in the worktree**, as `node_modules` is. What a setup writes anywhere else
  goes away with its container. For other languages, choose a folder of the project, for example
  with `BUNDLE_PATH` or a virtual environment.
- **Work folder.** A script that a criterion names there is outside the mount. Keep it in the
  repository with `wl config set workspace repository`, or also mount the folder that
  `wl open <slug>` prints.
- `wl check` in your own checkout uses the dependencies that you installed there. A package with
  compiled code for another system can fail in the container.

The wrapper inspects the container's final status, so a command exiting 125 is still a command
result. It removes the container after execution. The image must already be available.

To choose another image or forward a variable, write a wrapper in the repository. This one gives the
setup the token of a private registry, by its name. The value stays in your environment, and no
other command receives it:

```sh
# .wholeloop/run-container.sh: runs a project command in a container.
fail() { printf '%s\n' "$1" > "$WHOLELOOP_WRAPPER_ERROR"; exit 1; }
set -- --network none
if [ "$WHOLELOOP_PURPOSE" = setup ]; then
  [ -n "$NPM_TOKEN" ] || fail 'Set NPM_TOKEN to install the dependencies.'
  set -- --network bridge --env NPM_TOKEN
fi
id=$(docker create --pull never "$@" --user "$(id -u):$(id -g)" --env HOME=/tmp \
  --mount "type=bind,source=$WHOLELOOP_WORKTREE,target=/work" --workdir /work \
  node:22 sh -c "$WHOLELOOP_COMMAND") || fail 'Docker could not create the container.'
trap 'docker rm -f "$id" >/dev/null 2>&1 || :' EXIT
trap 'exit 143' TERM HUP INT
docker start -a "$id"
state=$(docker inspect --format '{{.State.Status}}:{{.State.ExitCode}}:{{.State.Error}}' "$id")
case "$state" in
  exited:*:) code=${state#exited:}; exit "${code%:}" ;;
  *) fail 'Docker could not run the container.' ;;
esac
```

Bind it with `wl config bind run.project command "sh .wholeloop/run-container.sh"`. A binding keeps
the text that a recipe had when you applied it. To get a newer one, run
`wl config bind run.project none`, remove that binding from the file it names and apply it again.

### Remote host

For a build host with the same worktree path on a shared filesystem, put this recipe in
`.wholeloop/recipes/example-remote/recipe.json`:

```json
{
  "bindings": {
    "run.project": {
      "channel": "command",
      "source": "sh .wholeloop/run-remote.sh"
    }
  },
  "detect": { "cli": ["ssh"] }
}
```

Put this wrapper in `.wholeloop/run-remote.sh`. In this example `build-host` is an SSH host
chosen by the repository. The SSH session streams stderr and saves stdout with a three-digit
exit status appended by the remote shell. This preserves even a command exit of 255, which
SSH also uses for connection failures.

```sh
#!/bin/sh
set -eu
quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
output=$(mktemp)
trap 'rm -f "$output"' EXIT
# The local quoting sends the worktree and command as literal remote shell arguments.
# shellcheck disable=SC2029
if ssh build-host "cd $(quote "$WHOLELOOP_WORKTREE") || exit 1; sh -c $(quote "$WHOLELOOP_COMMAND"); printf '%03d' \$?" > "$output"; then
  status=$(tail -c 3 "$output")
  size=$(wc -c < "$output")
  case "$status" in
    [0-2][0-9][0-9]) ;;
    *) printf '%s\n' 'The build host did not report a command status.' > "$WHOLELOOP_WRAPPER_ERROR"; exit 1 ;;
  esac
  head -c "$((size - 3))" "$output"
  exit "$(printf '%s' "$status" | sed 's/^0*//;s/^$/0/')"
fi
printf '%s\n' 'Cannot reach the build host or enter the worktree.' > "$WHOLELOOP_WRAPPER_ERROR"
exit 1
```

Run `wl config apply example-remote` to opt in. `wl doctor --all` shows the effective binding
and its source. Check records and pull request verification name where the checks actually ran.

## Turns in another environment

A turn that `wl` starts without a person runs on your machine with your permissions: it can read any file that you
can, and reach any address. The `run.agent` point runs each of those turns somewhere else, with only what it needs:

| Of a turn | What the environment gets |
| --- | --- |
| Folders | The checkout of the run, a home of its own and the folder of its calls to `wl`. The reader of a review cannot change the checkout |
| Git | Its data, to read. A turn cannot change a branch, a hook or the configuration |
| Variables | The sign-in of its client, the language of the terminal and the names in `turn-env`. No value is written into an argument |
| Network | The addresses that the wrapper lets through. `wl` names the ones of the client |
| Records, policy and queue | Nothing. `wl` inside is a small script that asks the real one outside |

**The loop is the same.** `wl` outside answers each call, and only the ones of the step that the turn has. Commits, checks
and the pull request are still its work.

- **The checks need an environment too.** They run the code that the turn wrote, so `wl` starts nothing until
  `run.project` is bound.
- **The commit hooks do not run**, because their code can be part of the change. The pull request says so.
- **A credential in the Git configuration of the repository stops the run**, because the turn would read it. Keep it in a
  credential helper.
- **An environment that does not start costs no attempt.** The run waits and tries again, and the factory takes nothing new.
- **Nothing stays.** What a turn left running is removed when it ends, and by the next start if `wl` was killed.
- **Its home stays in your records**, so the next turn goes on with the conversation and its usage can be read.
- `wl run`, `wl log` and the pull request name the environment, and `wl doctor --all` shows it.

Your own session, the research and the commands that you run in that checkout stay on this machine.

A policy can require an environment, once `wl` has tried to leave it and could not. See
[Require an environment whose limits hold](autonomy.md#require-an-environment-whose-limits-hold).

### Docker

```console
$ wl config apply container-docker
$ wl config apply agent-docker --value image=team/agents:3 --value hosts=none
```

The image is yours, and Docker has to have it already. It needs the client that you use, Git and Node.js. Each turn has its
own container, without capabilities, with your user and with a network that has no way out. A second container lets only
the named addresses through.

- **A model of your own hardware** needs its address in `hosts`, separated by commas:
  `hosts=host.docker.internal:11434`. The settings of the client in the repository have to use that same address.
- **The sign-in comes from a variable**, because no file of your home is there: `CLAUDE_CODE_OAUTH_TOKEN` or
  `ANTHROPIC_API_KEY` for Claude Code, `CODEX_API_KEY` for Codex and `OPENCODE_API_KEY` for OpenCode. The key of another
  provider needs its host too.
- **Codex runs without its own sandbox there**, because it cannot start one inside a container. The container takes its
  place.

`npm run measure:agent -- --image <image>` takes each client through a whole change in real containers. It also cuts turns
in the middle, and tries to read the records and to reach another address. A stand-in answers for the model, so it needs
no account.

### Your own wrapper

A command binding receives everything in variables. Lists have one item in each line:

| Variable | What it says |
| --- | --- |
| `WHOLELOOP_PURPOSE` | `turn` to run one, `end` to remove what one left running, or `identify` to print what changes when the environment does, such as the id of an image. A wrapper that prints nothing is tried again only when its command or a script that it names changes, and once a day by the factory |
| `WHOLELOOP_COMMAND` | What to run there with `sh -c`. Its output and its exit code are the ones of the wrapper |
| `WHOLELOOP_RUN`, `WHOLELOOP_TURN` | The run and a name for this turn that is never used again. For `end`, an empty turn means every one of the run |
| `WHOLELOOP_WRITE`, `WHOLELOOP_READ` | The folders and files that it needs, to change or only to read. They must have the same paths there, and a path of the second list can be inside one of the first |
| `WHOLELOOP_WORKTREE` | The checkout, which is also in one of the two lists |
| `WHOLELOOP_VARIABLES` | The names of the variables to give it. Pass no other, and no value in an argument, because anybody on the machine can read those |
| `WHOLELOOP_HOSTS` | The addresses that the client needs, separated by commas |
| `WHOLELOOP_WRAPPER_ERROR` | The file to write the reason in when the environment does not start |

Set `WHOLELOOP_SANDBOX=outer` for the command when a client cannot start its own sandbox there.

This one needs no container. It uses `bubblewrap`, which most Linux distributions have, and it does not limit the network:

```sh
# .wholeloop/run-agent.sh: runs a turn that sees only its own folders.
# It ends with wl, so nothing is left to remove.
[ "$WHOLELOOP_PURPOSE" = turn ] || exit 0
command -v bwrap >/dev/null || { echo 'Install bubblewrap.' > "$WHOLELOOP_WRAPPER_ERROR"; exit 1; }
set -f
IFS='
'
set -- sh -c "$WHOLELOOP_COMMAND"
for path in $WHOLELOOP_READ; do set -- --ro-bind "$path" "$path" "$@"; done
for path in $WHOLELOOP_WRITE; do set -- --bind "$path" "$path" "$@"; done
keep=" $(printf '%s ' $WHOLELOOP_VARIABLES)"
for name in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
  case "$keep" in *" $name "*) ;; *) unset "$name" ;; esac
done
export PATH=/usr/local/bin:/usr/bin:/bin WHOLELOOP_SANDBOX=outer
exec bwrap --unshare-all --share-net --die-with-parent --proc /proc --dev /dev --tmpfs /tmp \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind /etc /etc "$@"
```

Bind it with `wl config bind run.agent command "sh .wholeloop/run-agent.sh"`. It starts where the binding was chosen, so a
change cannot bring its own version of the script.
