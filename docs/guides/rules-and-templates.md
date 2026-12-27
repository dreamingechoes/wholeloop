# Rules and templates

Have every change follow the rules of the repository and the shape that your team uses.

## Repository rules

`wl rules` lists guidance, contribution guides, pull request templates, commit conventions and
hooks, ownership files and repository skills. Each entry names its source. `wl doctor` summarises
the inventory and returns it in JSON. Use `wl rules --step build --for <slug>` to see the rules
relevant to one step. The steps are `plan`, `build`, `commit`, `pr` and `release`.

Read the files and any applicable skill named in `Rules:` before doing the step. Skill names
and descriptions are matched against the work. `wl build commit` checks conventional subjects
and static commitlint header rules before its hooks. The refusal quotes the declared rule.
Hooks still run for policies the core cannot read as data.

When rules disagree, use this order:

1. **Guarantees.** The person's decisions and required approvals stand. A command commits
   only the tree that passed, even if a guide says to skip the checks. Work stays in the files
   for that step.
2. **Repository rules.** Follow the order from `wl rules`. The active client's override, when
   present, comes before shared guidance, then the contribution guides. For example, a guide
   containing `` Branch pattern: `team/{slug}` `` wins over the `branch` setting.
3. **Settings.** Those the repository shares come first, then yours for this repository, then
   yours for every repository. See [who a setting applies to](../reference/settings.md#who-a-setting-applies-to).
4. **Defaults.** With no branch rule or setting, use `{type}/{issue}-{slug}`.

Use `` Approvals: `spec-and-result` `` in a guide to require review of both the spec and result.
A guide can add an approval. Skipping one requires an explicit approvals preference from the
person. Use `` Commit cadence: `single` `` or `` Commit cadence: `small` `` to describe how to
group work. Every commit still needs the checks and approval that apply to it.

`wl rules` and `wl doctor --all` report conflicting declarations and the source that takes precedence.
`Rules:` marks the source applied to each decision. `wl config show` names the source of a
repository-controlled setting, and `wl config set` points to the rule when it owns the value.

`wl pr` fills the repository's template with the recorded reason, visible behaviour and files,
and verification. It removes template comments and names missing information the person provides,
such as screenshots. Each piece of evidence appears in one template section, with only unmatched
records and the collapsed spec under **wholeloop** (the spec can also have its own section). Without a template
it uses the usual description. It suggests reviewers from CODEOWNERS for the changed paths.
The person chooses whom to ask.

A description begins with what the build wrote for the reviewer, in `summary.md` next to the spec: the problem in a few
sentences, **What changes**, **How to try it** and **Alternatives rejected**. It is apart from the message of the commit,
which is plain text. `wl build finish` leaves the headings ready, and an unattended build cannot commit until the file is
complete. `wl` checks its shape and never its truth, so the steps say that nobody ran them.

What follows comes from the records: the changed files, the criteria with their evidence, the checks and the review, with
one column for the scores of each round. The reviewers, the small findings and the detail of a policy are folded. With a
[template](#your-own-templates) of your own, each part goes to the heading that asks for it.

Use `wl pr <slug> --update` to refresh an open description after recording a person's check or a
correction. It keeps edits to the template sections. To replace a particular section with the
person's words, run `wl pr <slug> --update --section "<name>" --note "<text>"` after they give them.

`wl lessons` suggests an owning file for a repository lesson. A commit message lesson goes to the
commit guide, a check lesson to the documented checks, and building and reviewing lessons to the
active guidance. A pull request lesson goes to the guide's pull request section, or to the template
when it is the only source.

Without a section for a commit or check lesson, the contribution guide or repository guidance is the
starting point. `wl plan start --lesson <id>` names the file for the spec's Context and records it.
After the adoption merges, builds read the file with their other rules and `wl lessons` follows
whether the pattern recurs.

Guidance may name a local Markdown knowledge folder such as `.agent/` or `docs/agents/`. Wholeloop
inventories its design, writing, repository and template files and reads an explicit precedence
section in its README. Step output names the applicable knowledge and matching repository skills and
agents before work starts.

The files in the plan determine whether design or writing guidance applies; after the first commit,
the actual changed files decide. A description supplies the kind of work only when paths are
unknown. A lesson about checks can point to the knowledge file that holds commands or gotchas.

For a hook installed through a Husky shim, rules names the repository's own hook.

If a shared `.wholeloop/config.json` is uncommitted when a build starts, review its diff and record
the person's choice with `wl build start <slug> --settings commit|use|leave`. The first commits the
chosen settings separately, the second checks using the chosen settings but leaves them out of the
commit, and the third builds without them.

The last two use a separate worktree to preserve the person's checkout. Skill and agent descriptions
are matched to the planned paths and, after the build, the recorded changed paths. Dependency
folders are excluded from guidance. Rules and doctor quote unread guidance about committing and name
possible conflicts with the approval setting.

## Your own templates

A spec, a PRD, a pull request, the issue of a slice and the task of a signal each have a built-in shape. To use your team's, or your own,
choose a Markdown file for it:

```text
wl config set spec-template docs/templates/spec.md --shared
wl config set prd-template docs/templates/prd.md
wl config set pr-template ~/templates/pull-request.md --user
wl config set issue-template docs/templates/issue.md --shared
wl config set signal-template docs/templates/signal.md
```

They follow [the order of every setting](../reference/settings.md#who-a-setting-applies-to), with one difference: the
template that the code host reads, such as `.github/pull_request_template.md`, wins over a personal
`pr-template`. Only a shared one can choose another file. To share a template, commit it together
with `.wholeloop/config.json`; a shared setting accepts only files of the repository. The value
`built-in` goes back to the built-in shape.

`wl template spec` prints the template in force and who chose it, and works for `prd`,
`pull-request`, `issue` and `signal` too. With `--default` it prints the built-in one, ready to save and edit.
`wl config detect` proposes files whose name says that they are a spec or PRD template, and
never applies them. `wl doctor` names a chosen template that cannot be used.

A template can add sections, put them in another order and explain each one in an HTML comment on
lines of its own. The comments guide whoever writes the document and do not count as content.

It has to keep the sections that `wl` reads, with their names: Goal, Acceptance criteria and Checks
in a spec, Problem, Goal, Acceptance and Slices in a PRD, and Acceptance criteria in an issue or a
signal. `wl config set` refuses one without them.

Every section that the template of a spec or a PRD adds needs an answer, or `N/A — <reason>`, before
`wl plan approve` accepts the plan.

`wl` fills in an issue by the names of its sections: Problem, What this delivers, Acceptance
criteria, Out of scope, Good to know, Measures and Waits for. What the template writes under one
of them follows what `wl` knows, so a criterion that every issue shares goes there once. A part
that the template does not name goes at the end, and a section of your own without text says that
the plan does not answer it.

`wl plan start` copies the template next to the spec and prints `Template: <path>`. That copy is the
one the plan answers to, so a later edit of the original changes only the plans that start after it.

A PRD skeleton has the sections of the template, and an imported PRD keeps its own and gains the
ones it lacks. An open pull request also keeps the shape it was opened with, and a recorded result
without a section of its own stays under **wholeloop**.

When a template is missing or lost a section that `wl` reads, `wl plan start` stops before
creating anything. `wl pr` goes on with the built-in shape and says so, because the work is
already done.

<!-- navigation: npm run docs writes it -->

---

[← Checks that the builder does not see](reserved-checks.md) · [All the pages](../README.md) · [Commands →](../reference/commands.md)
