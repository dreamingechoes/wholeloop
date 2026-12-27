# Checks that the builder does not see

Keep some checks for yourself, so that a change cannot do exactly what they look at and nothing more.

## Write them

Whoever builds a change reads its criteria and its tests, and often writes them. A change can then do exactly what they
look at and nothing more. You can keep some checks for yourself:

```text
$ wl plan reserve unique-products
Reserved checks of unique-products: ~/…/runs/unique-products-3f9a1c/reserved
  reserved.md   the rules, with the command that checks each one
Write them there, and run wl plan reserve unique-products --check.
```

`reserved.md` has one rule in each line, with the forms `checked by command` and `checked by app command` of a spec. The
files that a command needs go next to it, in any language, and the command finds them in `reserved/`:

```markdown
- [ ] Two products with the same title stay in the list — checked by command "node reserved/same-title.mjs"
- [ ] The first of two equal products stays, in its place — checked by command "sh reserved/order.sh"
```

`--check` runs them on the code of today and says which ones fail there. One that passes already is allowed: it protects
something that works. You approve them with the plan, and a change of a rule or of one of its files asks for another approval.

When everything else of an attempt passed, `wl check --for` opens a clean copy of exactly those files, prepares it, puts
`reserved/` there and runs each rule, in `run.project` when it is bound. Only the files that passed can be committed.

| Result | What happens |
| --- | --- |
| Passed | The rule holds on these files |
| Failed | The attempt failed. The builder reads the rule, and nothing of its command or its output |
| No answer: it could not start, or took too long | It never counts as passed, and it uses no attempt. `wl plan reserve <slug> --last` tells you why |

Each failure tells the builder a little about the rule, so `wl plan reserve <slug>` counts them. The builder is asked to add
a visible test first, and the record says whether one changed. After `reserved-rounds` failures of the same rule, 2 unless
you set another number, the build stops for you, also under a policy. The rule can be the one that is wrong:

| You want to | Command |
| --- | --- |
| See why it failed | `wl plan reserve <slug> --last` |
| Correct the rule | Edit it, then `wl plan check <slug>` and `wl plan approve <slug>`. The attempts that it used come back |
| Let the builder go on | `wl plan reserve <slug> --more` |
| Take the change as it is | `wl plan reserve <slug> --accept "<why>"`. The pull request shows the rule with your reason |

`--check` warns about a rule that says a value of its own files, because the builder reads the rule.

`--last` shows what each one printed. `wl plan reserve` works only in your own terminal, because the session that helps
you to plan is often the one that builds. The pull request and `wl view` have the rules with their results.

**Ask a model for them.** `wl plan reserve <slug> --write` asks the model of `reserve-model` for up
to `reserved-limit` rules once the plan passed its check. It reads what was asked for, the spec and
the code, and its [guide](models.md#choose-the-guide-that-each-model-reads) tells it to use what
your repository already has to run a test.

`wl` runs what it wrote on the code of today. A rule that cannot start goes back once and is then
left out, and at least one has to fail there, because a set that passes without the change says
nothing about it.

Another model then reads the rules and takes away the ones that the task does not ask for. `wl plan
reserve <slug>` shows what was left out and why. Read the rest, correct it, and approve it with the
plan: nothing uses it before that. A policy can do the same [with nobody
there](#checks-from-another-model).

**What is not secret.** The files live with the records of `wl`, and never in the repository. A turn on your machine can
still read what you can, so a builder that looks for them finds them. A turn in
[an environment of its own](../extending/environments.md#turns-in-another-environment) does not receive that folder. The code of the
change also runs next to them in the copy.

## Checks from another model

With nobody there, nobody writes [checks that the builder does not see](#write-them). A
model that does not build the change can do it:

```text
$ wl config set reserve-model <model> --user
$ wl policy grant --until ready --points spec,result,ready --review angles --reserved --preview
…
Each change needs reserved checks: up to 3, written by <client> <model>, which does not build it.
  A second reader, <client> <other model>, takes away the ones that the task does not ask for.
  The builder only learns the rule that failed.
  They are two more turns. Usually: not enough to compare yet (no changes with these models, and it takes 5).
  The builder could look for them when its turns run on this machine. Grant with --isolated to keep it away from them.
```

They are written once the spec is approved and before the build starts.

| What happens | With `--reserved` | Without it, once `reserve-model` or `reserve-client` is set |
| --- | --- | --- |
| The checks passed | The policy decides, and its evidence says that a model wrote them and no person read them | The same |
| None is left for a task | The task waits for you once, and nothing is built. Write one yourself, or grant the policy without the option | The build goes on, and the pull request says that there are none |
| The model could also build | The grant is refused, and it says what to change. `wl` compares the names of the models, so name both when they use the same client | It is allowed, and the pull request says it |
| A client or your project could not answer | The task waits, and is tried again as after any other problem of the project | The same |

`reserved-for normal,hard` leaves out the easy tasks. The grant keeps the difficulties that you saw. Your own reserved checks
count too, and then no model writes any. When you review a change yourself, your review is enough.

Both turns count in the limits of the policy, and `wl cost` shows them as a step of their own. No preset includes
`--reserved`.

<!-- navigation: npm run docs writes it -->

---

[← Choose models](models.md) · [All the pages](../README.md) · [Rules and templates →](rules-and-templates.md)
