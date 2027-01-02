<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write a recipe**

# Write a recipe

> **In short.** A recipe is one file that says how `wl` reads a tool: which commands, which keys it needs and how to
> know that a project uses it. Write it once, and every other project gets it with one command.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [The file](#the-file)
- [Every part of the work](#every-part-of-the-work)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You connected a tool by hand with [a command of your own](project-tools.md), it works, and a second project needs the
same. Or you want your team to have it without knowing how it is done.

Look first at [the ones that exist](#every-part-of-the-work). If one is close, copy it and change it.

## The file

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

- **`bindings`** has the commands. [Tasks](tracker.md#read-tasks-from-another-place),
  [cards](tracker.md#move-the-cards-of-another-tracker),
  [errors](errors-and-signals.md#read-new-errors) and the other points say what each one has to print.
- **`values`** are what the person says once, such as the name of a list. They go into the command as one quoted
  word each, so `--` before them keeps one that starts with a dash from being an option. The name of a point can be
  one of them too, as in `flag.{{flag}}`, and the recipe then serves for each flag.
- **`defaults`** has what a value is when nobody gives it, such as the memory of a check. A value without one is
  asked for.
- **`variables`** are what the command reads from the environment. `wl setup`, `wl config detect` and `wl doctor`
  name the ones that are missing. Never write a key in the file.
- **`detect`** is the sign: a tool that is connected to the client, a command on the PATH, a file at the root of
  the repository or a dependency. Without a sign, a person can still apply it by its name.

Four rules keep a recipe honest:

1. **A failed read ends with an error.** An empty list says that there is nothing to do.
2. **Ask until there are no more pages.**
3. **Never repeat an answer of the service**, also when it fails, because it can hold private data. Say its status.
4. **Know who you are.** Some services answer without a sign-in, with less. Ask who the account is first.

`tasks.item` reads one task by its id, as [this section](tracker.md#read-one-task-again) explains. Then try it. Both
commands only read:

```sh
wl config apply example-tracker --value list="Ready"
wl factory next
```

A recipe that comes with `wl` also needs its cases in `test/check/service-recipes.test.ts`. A stand-in answers for
the service there, and the same cases run for every recipe: a missing variable, a key that is refused, a request
that fails, an answer of another shape, several pages, and a secret that must not appear.

## Every part of the work

These are the parts of the work that can depend on another tool, with the recipes that exist. For a tool that is not
here, write yours. A part without a recipe that fits you takes any command.

| Part | Recipe and what it does | What it needs | Tried with a real account |
| --- | --- | --- | --- |
| Tasks | [linear-issues](../../recipes/linear-issues/recipe.json): the issues of a team in one state, and it comments and moves them | `LINEAR_API_KEY` | Not yet |
| Tasks | [jira-issues](../../recipes/jira-issues/recipe.json): the issues of a project in one status, and it comments and moves them. Jira Cloud | `JIRA_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | Not yet |
| Tasks | [github-issues](../../recipes/github-issues/recipe.json): the issues with a label | `gh` | Uses the sign-in of `gh` |
| Tasks | [github-milestone](../../recipes/github-milestone/recipe.json): the issues of a milestone | `gh` | Uses the sign-in of `gh` |
| Tasks | [github-column](../../recipes/github-column/recipe.json): the cards of a column of a project | `gh` | Uses the sign-in of `gh` |
| Tasks | [markdown-list](../../recipes/markdown-list/recipe.json): a list in a file of the repository | Nothing | Needs no account |
| Research | [confluence-documents](../../recipes/confluence-documents/recipe.json): the pages of a space that have the words of the question. Confluence Cloud | `CONFLUENCE_URL`, `CONFLUENCE_EMAIL`, `CONFLUENCE_API_TOKEN` | Not yet |
| Research | [notion-documents](../../recipes/notion-documents/recipe.json): the pages that you shared with your integration, found by their title | `NOTION_TOKEN` | Not yet |
| Exposure | [launchdarkly-exposure](../../recipes/launchdarkly-exposure/recipe.json): the percentage of a flag of true and false, and the command of each step for you to run | `LAUNCHDARKLY_ACCESS_TOKEN` | Not yet |
| Exposure | [flipper-exposure](../../recipes/flipper-exposure/recipe.json): the same, for a flag that the application keeps | `bundle` | Needs no account |
| Errors | [sentry-errors](../../recipes/sentry-errors/recipe.json): the errors after a release, and the unresolved ones as [signals](errors-and-signals.md#write-a-source-of-signals) | `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Not yet |
| Numbers | [posthog-signups](../../recipes/posthog-signups/recipe.json): the signups of seven days | `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_API_KEY` | Not yet |
| Numbers | [http-page-weight](../../recipes/http-page-weight/recipe.json): how much a page weighs | `WHOLELOOP_PAGE_URL` | Needs no account |
| Notices | [slack-notice](../../recipes/slack-notice/recipe.json): a message in a channel, or to one person, when something needs you | `SLACK_WEBHOOK_URL` | Not yet |
| Notices | [notify-macos](../../recipes/notify-macos/recipe.json): a notice on the desktop of macOS | `osascript` | Needs no account |
| Notices | [notify-linux](../../recipes/notify-linux/recipe.json): a notice on the desktop of Linux | `notify-send` | Needs no account |
| Upkeep | [npm-updates](../../recipes/npm-updates/recipe.json): the dependencies that have a new version | `npm` | Needs no account |
| Isolation | [container-docker](../../recipes/container-docker/recipe.json): the checks of the project run in a container | `docker` | Needs no account |
| Isolation | [agent-docker](../../recipes/agent-docker/recipe.json): a turn of the client runs in a container | `docker` | Needs no account |

Two parts have no recipe, because a command cannot know how your team writes: the
[documents](project-tools.md#a-step-prepared-by-a-repository-skill) of `prd.import` and `prd.publish`, and the messages
of `comms.<audience>`.

The recipes of a service follow its public documentation:

- **Linear and Jira** order the tasks as their board does. An issue that waits for another one stays in the queue until
  the other is finished.
- **Sentry** asks `sentry.io` unless `SENTRY_URL` names another address.
- **Confluence** reads up to five pages that have all the words of the question, and **Notion** up to five whose title
  fits.
  Both give the title, the address and the date of each page, so a finding can name its source. They never write.
- **LaunchDarkly** reads the default rule of the flag. It does not count the people that another rule or a target names.
  `LAUNCHDARKLY_URL` names another address. You run the command of each step, with a token that can write flags, and
  `wl rollout` reads the percentage back.
- **Slack** hears the work, why it stopped, the next command and the link. Whoever reads the channel reads them too.

## Situations that you will meet

**It works in your terminal and not here.** Usually it is the key: `wl` runs the command with the environment of the
place where it started. `wl doctor` names the variables that are missing.

**The list is always empty.** Run the command by itself. If it prints an error and ends with 0, `wl` reads it as *there
is nothing*. That is why the first rule is to end with an error.

**You want to change one that comes with `wl`.** Copy its file to `.wholeloop/recipes/` with the same name. Yours is
used instead.

## Questions

**Can I share it with others?** Yes. It has no keys in it, only their names. If it is for a tool that many people use,
[send it to us](../../CONTRIBUTING.md).

**What happens when I change it?** What was applied stays as it was. Apply it again, and give the policy again if there
is one, because you said yes to another command.

**Related:** [Connect the tools of a project](project-tools.md) · [Connect a tracker](tracker.md) ·
[`wl config`](../reference/commands/config.md)

<!-- navigation: npm run docs writes it -->

---

[← Interface reference](../reference/interfaces.md) · [All the pages](../pages.md) · [Connect the tools of a project →](project-tools.md)
