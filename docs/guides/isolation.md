# Limit what a turn can reach

Decide which variables, files and addresses a model can use when you are not there.

## Choose what a turn receives from your environment

A terminal often holds the tokens of its owner: a registry, a cloud account, a code host. A turn that runs without you
does not receive them, and neither does the code that its checks run. They receive a list:

| Who | What it receives |
| --- | --- |
| The turn of the client | What any program needs, the sign-in of that client, where each client keeps its records, and the names in `turn-env` |
| The checks, the setup, the app, the commit hooks and the command of a goal | The same without the sign-in of the client |
| `wl` itself, when it publishes, reads the queue and the signals, or tells you something | Everything, because no model works there |

What any program needs is `PATH`, `HOME`, the user, the language, the time zone, the temporary folder, the folders where
version managers and package managers keep their tools, the names for Git commits, and `WHOLELOOP_*`. A proxy is also in
the list, unless its address has a password.

If the checks need another one, name it. Only the name is kept, never its value:

```sh
wl config set turn-env DATABASE_URL,STORYBOOK_*
wl policy grant --until draft
```

The grant shows the names that a turn will receive, and those that look like a credential and stay out:

```text
Variables of a turn and its checks: DATABASE_URL, HOME, LANG, PATH, SHELL, TMPDIR, USER.
Only the client also receives OPENCODE_API_KEY.
They look like credentials and stay out: REGISTRY_TOKEN. If the checks need one, run wl config set turn-env <name> and grant again.
```

- **The grant keeps the names,** so a change cannot add one for itself. After you change `turn-env`, grant again.
- **A missing one is said as such.** When the base passes its checks with every variable and fails with the list, the
  factory takes nothing new. It says which names the project mentions and stay out.
- **`wl doctor` names** what is in `turn-env` and is not set.
- **A key of the client in `turn-env` also reaches the checks.** Leave it out: `wl` already gives it to the client.
- **Signing a commit with an agent** needs its socket. Add `SSH_AUTH_SOCK` if your commits are signed that way.
- **A server of tools that your client starts** can also need a variable of its own. Add its name.
- **A grant from before the list** still passes every variable, and `wl policy show` says so.

This limits variables, not files. A turn still runs as your user, so it can read what you can read. To limit the files and
the network too, [give the turns an environment of their own](../extending/environments.md#turns-in-another-environment).

## Require an environment whose limits hold

With an [environment for the turns](../extending/environments.md#turns-in-another-environment), a grant can require it:

```text
$ wl policy grant --points spec,result --isolated
Environment: agent-docker, tried just now
  files outside the worktree   out of reach
  records of wl                out of reach
  variables                    6 passed, 23 left out
  other addresses              out of reach
  service of the model         answers
Checks: container-docker, tried just now
  files outside the worktree   out of reach
  sign-in of the client        out of reach
  network                      out of reach
```

`wl` does not believe the binding. It runs a small program of its own inside, which tries to leave: it looks for a file, a
variable and an address that `wl` left outside for this, and asks `example.com`, which exists to be asked. No model works,
and none of your values is used. If something gets through, the grant is refused and names it.

- **It is tried again** before the next turn when a binding, its image or a client changes. A factory also tries it once
  a day, before it takes new work.
- **If a limit stops holding,** no turn starts. The factory takes nothing new, tells you, and goes on by itself once it holds.
- **`wl doctor`** shows a limit that did not hold, and `wl doctor --all` the date of the last trial.
- **It works in both ways.** A person who approves each step can require it too.

| What | On this machine | In an environment that passed |
| --- | --- | --- |
| Your files, keys and other projects | A turn can read what you can | Out of reach |
| The records, the policy and the queue of `wl` | Protected by the permissions of the client | Out of reach |
| Variables | Only the names of the list | Only the names of the list |
| The network | Whole | The addresses that you named |
| The checks of the change | Run as you, without the sign-in of the client | Without your files, your sign-in and the network |
| The checkout of the run, and the history of the repository | Can be read | Can be read |
| What the turn sends to the service of its model | Everything that it reads | Everything that it reads |
| Your own sessions, the research, and what you run in that checkout | On this machine | On this machine |

The trial shows that these doors are closed today. It does not prove that Docker, or any other program that makes the
walls, has no defects.

Without `--isolated` a policy works as before, and the grant says in one line where the turns run.

<!-- navigation: npm run docs writes it -->

---

[← When nobody will answer](questions.md) · [All the pages](../README.md) · [Take tasks from a tracker →](queue.md)
