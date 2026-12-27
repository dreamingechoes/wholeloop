<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Limit what a turn can reach**

# Limit what a turn can reach

You will know which variables, files and addresses a model can use when you are not there, and close the ones that you want.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Give a variable to the checks](#give-a-variable-to-the-checks)
- [Require walls that hold](#require-walls-that-hold)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

A turn that `wl` starts runs as your user, so it can read what you can read. It never receives your whole environment: only
[a short list of variables](../reference/turns.md#which-variables-it-receives). To close your files and the network too, you
need an environment, such as a container.

## Give a variable to the checks

When the checks need one that is not in the list, name it. Only the name is kept, never its value:

```sh
wl config set turn-env DATABASE_URL,STORYBOOK_*
wl policy grant --until draft --points spec,result
```

The grant shows the names that a turn receives, and those that look like a credential and stay out. A change cannot add one
for itself, and after you change the list the policy has to be granted again.

- Leave the key of your client out: `wl` already gives it to the client, and here it would reach the checks too.
- If your commits are signed with an agent, add `SSH_AUTH_SOCK`.

`wl doctor` names what is in the list and is not set.

## Require walls that hold

[Give the turns an environment](../extending/environments.md#turns-in-another-environment), and require it in the grant:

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

`wl` does not believe the settings. It runs a small program inside that tries to leave, and refuses the grant if something
gets through. It tries again when the image, the client or a setting changes, and once a day. If a wall stops holding, no
turn starts and you are told.

[What a turn can reach](../reference/turns.md#what-it-can-reach) compares both ways. The trial shows that these doors are
closed today. It does not prove that the program that makes the walls has no defects.

## What can go wrong

| Message | What to do |
| --- | --- |
| `The policy was not granted, because something got through.` | The list says what. Correct the environment, then grant it again |
| `The checks received only the variables of the grant: wl policy show names them.` | A check needs one more. Add it to `turn-env` and grant again |

## Next

- [Run in another environment](../extending/environments.md), to write one

<!-- navigation: npm run docs writes it -->

---

[← When nobody will answer](questions.md) · [All the pages](../pages.md) · [Take tasks from a tracker →](queue.md)
