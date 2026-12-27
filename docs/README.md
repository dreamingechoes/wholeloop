# Documentation

wholeloop takes an idea to a reviewed pull request, and then sees what the change did. A model does the
work. `wl` checks it, records it and commits exactly what passed.

<!-- contents: npm run docs writes them -->
- [I want to…](#i-want-to)
- [The steps](#the-steps)
- [Every page](#every-page)
<!-- end of the contents -->

## I want to…

| I want to… | Start here |
| --- | --- |
| Try it without an account or a model | [See one change first](getting-started.md#see-one-change-first) |
| Make a first change in my project | [Your first change](getting-started.md#your-first-change) |
| Let it work alone | [Give a policy and try it first](guides/policy.md) |
| Know why it stopped | [Answer a run](guides/answer.md) |
| Give it the tasks of my tracker | [Take tasks from a tracker](guides/queue.md) |
| See all my work at once | [Follow the work](guides/follow-the-work.md) |
| Look up a command or a setting | [Commands](reference/commands.md) and [settings](reference/settings.md) |
| Connect a tool that my team uses | [Write a recipe](extending/recipe.md) |

## The steps

Each step can be used on its own, and nobody has to do the ones before it. [How they go one after
another](concepts.md#the-loop) is in the concepts.

| Step | Skill | What it leaves |
| --- | --- | --- |
| [Research](steps/research.md) | `wl-discover` | A brief where each finding names its source |
| [Frame](steps/frame.md) | `wl-frame` | A problem, and whether it is worth solving |
| [Plan](steps/plan.md) | `wl-plan` | An approved spec, with criteria that can be checked |
| [Build](steps/build.md) | `wl-build` | A commit with exactly the files that passed |
| [Review](steps/review.md) | `wl-review` | Problems with their place, or none |
| [Pull request](steps/pull-request.md) | `wl-build` | A draft with the evidence of each criterion |
| [Release](steps/release.md) | `wl-rollout` | Release notes, and the people who have the change |
| [Learn](steps/learn.md) | `wl-learn` | What the change did, and whether it stays |

The names of the skills are the same in every client. For example, `wl-plan` is `/wl-plan` in Claude
Code, `$wl-plan` in Codex and `@wl-plan` in OpenCode.

## Every page

They are in the order in which they can be read. Each one ends with a link to the next.

### Start

- [Getting started](getting-started.md): install it, prepare a project and make a first change.
- [Concepts](concepts.md): how a change goes through it, what never changes and what each word means.

### Steps

- [Research a question](steps/research.md): find out what is known, with its sources.
- [Frame a problem](steps/frame.md): decide whether it is worth solving.
- [Plan a change](steps/plan.md): turn an idea into a spec, and approve it.
- [Build a change](steps/build.md): get it on its own branch with everything passed.
- [Review a change](steps/review.md): have somebody else read it, once or from several angles.
- [Open a pull request](steps/pull-request.md): propose what passed, and follow it to its merge.
- [Release a change](steps/release.md): record the merge, and give it to more people step by step.
- [Learn from a change](steps/learn.md): see what it did, and decide what happens with it.

### Guides: beyond one change

- [Follow the work](guides/follow-the-work.md): what needs you, what happened and what comes next.
- [Split an initiative](guides/initiatives.md): take a large idea to its result in slices.
- [Work towards a goal](guides/goals.md): reach a number that no single change gives.
- [Send the proof of a change](guides/proof.md): one page that somebody else can check.
- [Follow a launch](guides/launch.md): its numbers and its new errors, between two decisions.
- [Know what a step costs](guides/costs.md): the time and the tokens, before and after.
- [Learn from what repeats](guides/lessons.md): write down what goes wrong again and again.
- [Stop, drop or clean up](guides/stop.md): end at any step, and leave nothing behind.

### Guides: let it work alone

- [Give a policy and try it first](guides/policy.md): say what may be decided without you.
- [Let a change go on alone](guides/run-alone.md): one change, as far as its policy allows.
- [When nobody will answer](guides/questions.md): settle questions and missing criteria beforehand.
- [Limit what a turn can reach](guides/isolation.md): its variables, its files and its network.
- [Take tasks from a tracker](guides/queue.md): whose tasks count, and which one goes first.
- [Merge with nobody there](guides/merge-alone.md): from the draft to the default branch.
- [Release with nobody there](guides/release-alone.md): from the merge to the people who use it.
- [Keep the factory running](guides/factory.md): work that is taken all the time, also after a restart.
- [Turn what goes wrong into tasks](guides/signals.md): errors, alerts and complaints.
- [Let routines propose maintenance](guides/maintenance.md): the small work that nobody asks for.

### Guides: when something stops

- [Answer a run](guides/answer.md): give it what it asks for.
- [Know what happened while you were away](guides/away.md): hear from it, and check each action.
- [Recover after a crash](guides/recover.md): go on where the work was.

### Guides: make it yours

- [Choose models](guides/models.md): for each step, for each difficulty, with its guide.
- [Review from several angles](guides/angles.md): one reader for each question, until it is good enough.
- [Checks that the builder does not see](guides/reserved-checks.md): keep some for yourself.
- [Rules and templates](guides/rules-and-templates.md): the rules of the repository, and the shape of your team.

### Reference

- [Commands](reference/commands.md): a page for each one, with its options and an example.
- [Skills](reference/skills.md): what you type in a client, and what each skill leaves.
- [Settings](reference/settings.md): what can be changed, and who it applies to.
- [Settings of approvals and budgets](reference/settings/approvals.md): what stops for you.
- [Settings of research, plans and goals](reference/settings/plans.md): sources, templates and ends.
- [Settings of the checks](reference/settings/checks.md): how a build is prepared and its tests are read.
- [Settings of the reviews](reference/settings/reviews.md): who looks, and how good it has to be.
- [Settings of the models](reference/settings/models.md): which client and model do each part.
- [Settings of the factory](reference/settings/factory.md): the queue, the merges and what you hear.
- [Settings of places and appearance](reference/settings/places.md): folders, branches and the terminal.
- [Checks](reference/checks.md): which commands prove a change, and how they are found.
- [How a criterion is proven](reference/evidence.md): what counts as evidence, in any language.
- [Formats of the documents](reference/documents.md): what `wl` reads in a spec, a PRD or a goal.
- [What counts as your decision](reference/decisions.md): and what a policy can decide.
- [How a research is checked](reference/research.md): its sources, its readers and its second look.
- [How a review is scored](reference/reviews.md): the questions, the score and the rounds.
- [How a result is measured](reference/measures.md): where a number comes from, and when it is read.
- [What a turn may do](reference/turns.md): its commands, its variables and its walls.
- [What the factory does](reference/factory.md): each pass, each merge and each reason to wait.
- [Files](reference/files.md): where everything is, and who can reach it.
- [JSON contracts](reference/contracts.md): what a script can read, and how it changes.

### Extending

- [Write a recipe](extending/recipe.md): connect a tool once, for every project.
- [Connect the tools of a project](extending/project-tools.md): hand a step to a skill, a command or a tool.
- [Connect a tracker](extending/tracker.md): read tasks from another place, and answer there.
- [Connect metrics and flags](extending/metrics-and-flags.md): read numbers, and move a flag.
- [Create a board](extending/board.md): the numbers of a launch in your analytics tool.
- [Read errors and signals](extending/errors-and-signals.md): what goes wrong in production.
- [Tell the person about a run](extending/notifications.md): in the place that you already look at.
- [Add a source of research](extending/research-source.md): a place that is neither the repository nor the web.
- [Write an angle](extending/angle.md): a question of your own for the reviews.
- [Write a guide](extending/guide.md): how your team plans or builds.
- [Write a maintenance routine](extending/routine.md): a small piece of work, on its day.
- [Write a convention](extending/convention.md): the checks of another tool or language.
- [Run in another environment](extending/environments.md): a container or another machine.
- [Add a client](extending/client.md): use `wl` from another one.
- [Add a code host](extending/code-host.md): one that is not GitHub or GitLab.
- [Interface reference](extending/interfaces.md): the types and schemas, from the code.

### Contributing

- [Find your way in the code](contributing/code.md): its layers, and where each decision is made.
- [Write documentation](contributing/documentation.md): how these pages are written, with a template for each kind.
