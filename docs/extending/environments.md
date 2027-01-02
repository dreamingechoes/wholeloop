<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Run in another environment**

# Run in another environment

> **In short.** The checks of a project, and the turns that `wl` starts, can run in a container or on another machine.
> You give one command that takes them there.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Project commands in another environment](#project-commands-in-another-environment)
- [Turns in another environment](#turns-in-another-environment)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

The checks need a system that is not yours, such as another version or another operating system. Or you want a model
that works alone to see only its folder.

They are two different things, and you can have one without the other, except that a turn in an environment also needs
one for the checks.

## Project commands in another environment

The `run.project` point chooses the environment for the repository's checks, setup, criterion commands, formatter and
sensitivity trial. The trial uses the same binding with its own disposable worktree. Without a binding (or with channel
`none`), the commands run locally. Git, pull request operations and metric readers remain on the host. The turns of a
client have [a point of their own](#turns-in-another-environment). A person's binding takes precedence over the
repository's binding.

The command that takes them there is a *wrapper*. It gets the same environment as a local command, with the command to
run in `WHOLELOOP_COMMAND` and the actual checkout in `WHOLELOOP_WORKTREE`. `WHOLELOOP_PURPOSE` is `setup` for the
command that installs the dependencies, `identify` to print the id of its image or nothing, `end` to remove what a
command left running, and `command` for any other.

`WHOLELOOP_TURN` is a name that only this command has, and `WHOLELOOP_RUN` its run, when it has one. Put both where you can
find them later, as in the labels of a container.

When `wl` was ended suddenly, the next one calls the wrapper with `end` and the same two names. An exit code other than 0
says that something could not be removed, and the person is told. Without anything to remove, answer 0. For `end` the
command to run is `:`, so a wrapper that does not know it does nothing.

It starts in the checkout where the binding was selected, so a repository wrapper script remains the
same even in the detached trial. The wrapper must use `WHOLELOOP_WORKTREE` for the project command.
It returns the command's output and exit status.

If it cannot start the environment, it writes a reason to the host file named by `WHOLELOOP_WRAPPER_ERROR` before
exiting. This separates an unavailable environment from a command that fails with any exit code, including 125 or 255.
The error stops the attempt without recording a failed check or spending an attempt.

### Container

`wl config detect` proposes `container-docker` when Docker is on PATH. Only an explicit
`wl config apply container-docker --value hosts=registry.npmjs.org` records its binding, with the addresses of
your setup, or `none`. `--value memory=8g`, `cpus` and `processes` change a limit, and the same command with
other values changes them later. The recipe uses an existing local
`node:22` image, mounts only the worktree at `/work` and forwards no variable of the host.

- **The setup of a build reaches only the addresses that you name**, because it downloads the dependencies.
  Each command has its own container, and checks, criteria and the formatter have no network.
- **It has no special permission and no way to get one**, and limits that you can change: 4 GB of memory, two
  processors and 512 processes. A check that asks for more memory ends and says so.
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
if [ "$WHOLELOOP_PURPOSE" = end ]; then
  found=$(docker ps -aq --filter "label=wholeloop.turn=$WHOLELOOP_TURN") || exit 1
  [ -z "$found" ] || docker rm -f $found >/dev/null
  exit
fi
set -- --network none --label "wholeloop.turn=$WHOLELOOP_TURN"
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
the text that a recipe had when you applied it, and `wl doctor` says when your version has another one. To get it, run
`wl config bind run.project none`, remove that binding from the file it names and apply it again.

#### When a check needs more

| It needs | What to do |
| --- | --- |
| A port | Open it on `127.0.0.1`. Each check has its own container, so no other program has that port |
| A service, such as a database | Start it in the same command, before the tests, in an image that has it. Or write a wrapper that makes a closed network with both |
| The network | Keep an answer that was recorded, as in any test that cannot fail because of somebody else. If it has to ask, leave that check to your pipeline |
| More memory, processors or processes | Apply the recipe with a larger limit |
| A system that has no containers, such as the one that builds for a phone | Run it on your computer, and give the policy with `--without-walls` |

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

**The loop is the same.** `wl` outside answers each call, and only the ones of the step that the turn has. Commits,
checks and the pull request are still its work.

- **The checks need an environment too.** They run the code that the turn wrote, so `wl` starts nothing until
  `run.project` is bound.
- **The commit hooks do not run**, because their code can be part of the change. The pull request says so.
- **A credential in the Git configuration of the repository stops the run**, because the turn would read it. Keep it in
  a
  credential helper.
- **An environment that does not start costs no attempt.** The run waits and tries again, and the factory takes nothing
  new.
- **Nothing stays.** What a turn left running is removed when it ends, and by the next start if `wl` was killed.
- **Its home stays in your records**, so the next turn goes on with the conversation and its usage can be read.
- `wl run`, `wl log` and the pull request name the environment, and `wl doctor --all` shows it.

Your own session, the research and the commands that you run in that checkout stay on this machine.

A policy can require an environment, once `wl` has tried to leave it and could not. See
[Require an environment whose limits hold](../guides/isolation.md#require-walls-that-hold).

### Docker

```console
$ wl config apply container-docker
$ wl config apply agent-docker --value image=team/agents:3 --value hosts=none
```

The image is yours, and Docker has to have it already. It needs the client that you use, Git and Node.js. Each turn has
its own container, without capabilities, with your user and with a network that has no way out. A second container lets
only the named addresses through.

- **A model of your own hardware** needs its address in `hosts`, separated by commas:
  `hosts=host.docker.internal:11434`. The settings of the client in the repository have to use that same address.
- **The sign-in comes from a variable**, because no file of your home is there: `CLAUDE_CODE_OAUTH_TOKEN` or
  `ANTHROPIC_API_KEY` for Claude Code, `CODEX_API_KEY` for Codex and `OPENCODE_API_KEY` for OpenCode. The key of another
  provider needs its host too.
- **Codex runs without its own sandbox there**, because it cannot start one inside a container. The container takes its
  place.

`npm run measure:agent -- --image <image>` takes each client through a whole change in real containers. It also cuts
turns in the middle, and tries to read the records and to reach another address. A stand-in answers for the model, so it
needs no account.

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

This one needs no container. It uses `bubblewrap`, which most Linux distributions have, and it does not limit the
network:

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

Bind it with `wl config bind run.agent command "sh .wholeloop/run-agent.sh"`. It starts where the binding was chosen, so
a change cannot bring its own version of the script.

## Situations that you will meet

**It works here and fails in the container.** Nearly always something is installed only in your computer. The setup has
to put it inside the folder of the change.

**The checks need a database.** Start it in the wrapper, or let the container reach the one that you have. The checks
have no network in the recipe, so this needs a wrapper of yours.

**It is slow.** Each command starts a container. Keep the image ready, with the tools inside.

## Questions

**Do I need Docker?** No. Any program that runs a command somewhere else will do. There is an example without
containers.

**Does my own session run there?** No. Only the checks, and the turns that `wl` starts.

**Related:** [Limit what a turn can reach](../guides/isolation.md) · [What a turn may do](../reference/turns.md)

<!-- navigation: npm run docs writes it -->

---

[← Write a convention](convention.md) · [All the pages](../pages.md) · [Add a client →](client.md)
