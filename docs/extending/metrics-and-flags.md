<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Connect metrics and flags**

# Connect metrics and flags

Read the numbers of a change, and move its flag, with the tools that you use.

<!-- contents: npm run docs writes them -->
## Table of contents

- [A metrics recipe](#a-metrics-recipe)
- [Walk through an exposure recipe](#walk-through-an-exposure-recipe)
- [Change a flag only from where it was read](#change-a-flag-only-from-where-it-was-read)
<!-- end of the contents -->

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

For a personal recipe, put the same file at `recipes/example-metrics/recipe.json` under the per-user
wholeloop store (whose location `wl doctor` prints). The repository recipe wins over the personal
recipe, which wins over the bundled one. The repository layer also recognises
`recipes/<name>/recipe.json` as a fallback to `.wholeloop/recipes`. Each candidate is checked
against [recipe@1](../../schemas/recipe@1.json) and the binding rules.

Invalid candidates are reported and ignored, and the next valid source can supply the recipe. A
recipe only records declarations after a person chooses its apply command.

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
[evidence label](../concepts.md#evidence-label). See [Releasing in
steps](../steps/release.md#how-it-works).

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

<!-- navigation: npm run docs writes it -->

---

[← Connect a tracker](tracker.md) · [All the pages](../pages.md) · [Create a board →](board.md)
