<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Skills**

# Skills

What you type in a client. Each one has a page with three requests, what it asks and what it never does.

A skill tells the model of your client how to do one step with `wl`. [`wl install <client>`](commands/install.md) puts
them there. After the name you write what you want, in your own words and in your language.

| Skill | When | Claude Code | Codex | OpenCode |
| --- | --- | --- | --- | --- |
| [wl-setup](skills/wl-setup.md) | Get ready | `/wl-setup` | `$wl-setup` | `@wl-setup` |
| [wl-discover](skills/wl-discover.md) | Research | `/wl-discover` | `$wl-discover` | `@wl-discover` |
| [wl-frame](skills/wl-frame.md) | Frame | `/wl-frame` | `$wl-frame` | `@wl-frame` |
| [wl-plan](skills/wl-plan.md) | Plan | `/wl-plan` | `$wl-plan` | `@wl-plan` |
| [wl-build](skills/wl-build.md) | Build | `/wl-build` | `$wl-build` | `@wl-build` |
| [wl-qa](skills/wl-qa.md) | Acceptance | `/wl-qa` | `$wl-qa` | `@wl-qa` |
| [wl-review](skills/wl-review.md) | Review | `/wl-review` | `$wl-review` | `@wl-review` |
| [wl-rollout](skills/wl-rollout.md) | Release | `/wl-rollout` | `$wl-rollout` | `@wl-rollout` |
| [wl-learn](skills/wl-learn.md) | Learn | `/wl-learn` | `$wl-learn` | `@wl-learn` |
| [wl-goal](skills/wl-goal.md) | Several changes | `/wl-goal` | `$wl-goal` | `@wl-goal` |
| [wl-view](skills/wl-view.md) | Any time | `/wl-view` | `$wl-view` | `@wl-view` |

## What all of them do

- **They ask in the conversation**, and only what they could not find. *I do not know* is a good answer.
- **They run `wl` for you**, one command at a time. If your client asks for permission, you see the command first.
- **They stop where you decide.** They write down what you answered, and never answer for you. Some decisions, such as
  giving a policy, only work from your own terminal.
- **They go on where the last one stopped**, also from another client or on another day.

You do not have to call them by their name. *Plan this with wholeloop* works too, because a client looks for the skill
that fits. The name is only surer.

In a terminal without a client, [the commands](commands.md) do the same.

<!-- navigation: npm run docs writes it -->

---

[← wl repo](commands/repo.md) · [All the pages](../pages.md) · [wl-setup →](skills/wl-setup.md)
