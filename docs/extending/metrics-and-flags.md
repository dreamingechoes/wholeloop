<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Connect metrics and flags**

# Connect metrics and flags

> **In short.** With one command that prints a number, `wl` reads by itself what you would look at in a dashboard. With
> another one, it reads and changes a feature flag.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Connect one number](#connect-one-number)
- [A metrics recipe](#a-metrics-recipe)
- [Walk through an exposure recipe](#walk-through-an-exposure-recipe)
- [Change a flag only from where it was read](#change-a-flag-only-from-where-it-was-read)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

A plan says *checked by metric*, and each time you open the dashboard, copy the number and paste it. Or a rollout asks
you at which percentage the flag is.

Connect the number that you look at most. The rest can wait.

## Connect one number

A command that prints the number is enough. This one counts the questions of the last seven days in a file that your
support tool writes:

```sh
wl config bind metric.questions-about-dates command "node scripts/questions.mjs"
```

It can print only a number, as in `17`, or a number with its unit, as in `1.4 s`. From now on, a plan can say
`checked by metric "questions-about-dates" at most 2`, and `wl` reads it before and after.

For more than one project, make it [a recipe](recipe.md). The next part does it from the beginning, in a folder that you
can throw away.

## A metrics recipe

You can try all of it without touching a project of yours. This makes an empty repository and a store of its own, in a
clone of wholeloop:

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

Save this as `.wholeloop/recipes/example-metrics/recipe.json` in that repository. It says that `example-metrics count`
prints the number:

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

Write that program, which only prints 17:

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

The first line finds the recipe, because its program is there. The second one connects it. In the third one you see
`metric.signups` with its command. A recipe can also be found by a tool of your client, or by a dependency in
`package.json`, `Gemfile`, `pyproject.toml` or `go.mod`.

To have it in all your projects, put the same file in `recipes/example-metrics/recipe.json` of your store, whose place
`wl doctor` prints. The one of the repository goes first, then yours, then the one of `wl`.
[recipe@1](../../schemas/recipe@1.json) is the format.

One that is not valid is named and left out. A recipe does nothing until somebody applies it.

## Walk through an exposure recipe

The [Flipper exposure recipe](../../recipes/flipper-exposure/recipe.json) detects the dependency in
`Gemfile`. Its `flag.checkout` command reads the percentage of actors; the `re:` selector extracts
the numeric value and unit. Its `change` template has `{flag}` and `{percent}` placeholders, and
`{from}`, which is optional: the percentage that `wl` read last.

The recipe uses it to refuse a rise when somebody moved the flag in between, and [ends with
3](#change-a-flag-only-from-where-it-was-read) then. Lowering it is never refused, because turning
something off has to work from anywhere. `wl rollout` substitutes the approved flag and step values
and prepares the command for the person.

The next observation reads exposure through the bound command, and the recorded response carries its
[evidence label](../glossary.md#d-to-f). See [Releasing in steps](../steps/release.md#do-it).

The [HTTP page weight recipe](../../recipes/http-page-weight/recipe.json) demonstrates a command
reading a metric with a supplied origin. The [PostHog signup recipe](../../recipes/posthog-signups/recipe.json)
reads the service through its environment-provided configuration and credentials. Recipes declare
sources; credentials remain with the environment or tool.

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

## Situations that you will meet

**The number is right, and `wl` says that it cannot read it.** It prints something else with it, as a title. Print only
the number, or say which part it is with a [selector](../reference/measures.md#where-a-number-comes-from).

**The number of yesterday is another one today.** Some tools go on counting for hours. Read a period that has ended.

**You do not want `wl` to touch your flags.** Then connect only the command that reads. `wl` tells you what to change,
and you do it.

## Questions

**Is my data sent somewhere?** The command runs in your computer. `wl` keeps the number, where it came from and when it
was read.

**What if there is no program?** Say it in the plan as *checked by the person*, or bind the name with the channel
`person`. You will be asked for it.

**Related:** [How a result is measured](../reference/measures.md) · [Release a change](../steps/release.md) ·
[Let a policy release](../guides/release-alone.md)

<!-- navigation: npm run docs writes it -->

---

[← Connect a tracker](tracker.md) · [All the pages](../pages.md) · [Create a board →](board.md)
