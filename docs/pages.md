<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **All the pages**

# All the pages

Every page, in the order in which they can be read. Each one ends with a link to the next.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Start](#start)
- [Stories](#stories)
- [Steps](#steps)
- [Guides](#guides)
- [Reference](#reference)
- [Extending](#extending)
- [Contributing](#contributing)
<!-- end of the contents -->

## Start

- [Getting started](getting-started.md): install it, prepare a project and make a first change.
- [Philosophy](philosophy.md): why there is a harness, and what we believe.
- [Concepts](concepts.md): how a change goes through it, what never changes and ten words.
- [Glossary](glossary.md): every other word, with the page that explains it.

## Stories

- [Your first change](stories/first-change.md): from an empty terminal to a pull request, in the three clients.
- [A change through the full flow](stories/full-flow.md): every phase, and a criterion that comes back.
- [A large idea](stories/large-idea.md): from a problem to three small changes with one result.
- [A first night of the factory](stories/first-night.md): from the tasks to what you find in the morning.

## Steps

- [Research a question](steps/research.md): find out what is known, with its sources.
- [Frame a problem](steps/frame.md): decide whether it is worth solving.
- [Plan a change](steps/plan.md): turn an idea into a spec, and approve it.
- [Split a large idea](steps/slice.md): divide it into small changes, with one result.
- [Build a change](steps/build.md): get it on its own branch with everything passed.
- [Check acceptance criteria](steps/qa.md): ask for evidence before review.
- [Review a change](steps/review.md): have somebody else read it, once or from several angles.
- [Open a pull request](steps/pull-request.md): propose what passed, and follow it to its merge.
- [Release a change](steps/release.md): record the merge, and give it to more people step by step.
- [Learn from a change](steps/learn.md): see what it did, and decide what happens with it.

## Guides

### Beyond one change

- [Follow the work](guides/follow-the-work.md): what needs you, what happened and what comes next.
- [See all your work in a page](guides/view.md): each part of `wl view`, and how to answer from it.
- [Work towards a goal](guides/goals.md): reach a number that no single change gives.
- [Send the proof of a change](guides/proof.md): one page that somebody else can check.
- [Follow a launch](guides/launch.md): its numbers and its new errors, between two decisions.
- [Know what a step costs](guides/costs.md): the time and the tokens, before and after.
- [Learn from what repeats](guides/lessons.md): write down what goes wrong again and again.
- [Stop, drop or clean up](guides/stop.md): end at any step, and leave nothing behind.

### In a terminal, or as a factory

- [Give a policy and try it first](guides/policy.md): say what may be decided without you.
- [Run one change from a terminal](guides/run-alone.md): one change, as far as its policy allows.
- [Limit what a turn can reach](guides/isolation.md): its variables, its files and its network.
- [Take tasks from a tracker](guides/queue.md): whose tasks count, and which one goes first.
- [Let a policy merge](guides/merge-alone.md): from the draft to the default branch.
- [Let a policy release](guides/release-alone.md): from the merge to the people who use it.
- [Keep the factory running](guides/factory.md): work that is taken all the time, also after a restart.
- [Turn what goes wrong into tasks](guides/signals.md): errors, alerts and complaints.
- [Let routines propose maintenance](guides/maintenance.md): the small work that nobody asks for.

### When something stops

- [Answer what it asks](guides/answer.md): now, or say beforehand what happens.
- [Know what happened while you were away](guides/away.md): hear from it, and check each action.
- [Recover after a crash](guides/recover.md): go on where the work was.

### Make it yours

- [Choose models](guides/models.md): for each step, for each difficulty, with its guide.
- [Review from several angles](guides/angles.md): one reader for each question, until it is good enough.
- [Checks that the builder does not see](guides/reserved-checks.md): keep some for yourself.
- [Rules and templates](guides/rules-and-templates.md): the rules of the repository, and the shape of your team.

## Reference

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
- [What we have measured](reference/measurements.md): what we know of this way of working, and what we do not.
- [How a result is measured](reference/measures.md): where a number comes from, and when it is read.
- [What a turn may do](reference/turns.md): its commands, its variables and its walls.
- [What the factory does](reference/factory.md): each pass, each merge and each reason to wait.
- [Files](reference/files.md): where everything is, and who can reach it.
- [What can change](reference/stability.md): what you can depend on, and what a new version can change.
- [JSON contracts](reference/contracts.md): what a script can read, and how it changes.
- [Interface reference](reference/interfaces.md): the types and schemas, from the code.

## Extending

- [Write a recipe](extending/recipe.md): connect a tool once, for every project.
- [Connect the tools of a project](extending/project-tools.md): hand a step to a skill, a command or a tool.
- [Connect a tracker](extending/tracker.md): read tasks from another place, and answer there.
- [Connect metrics and flags](extending/metrics-and-flags.md): read numbers, and move a flag.
- [Create a board](extending/board.md): the numbers of a launch in your analytics tool.
- [Read errors and signals](extending/errors-and-signals.md): what goes wrong in production.
- [Have it tell you somewhere else](extending/notifications.md): in the place that you already look at.
- [Add a source of research](extending/research-source.md): a place that is neither the repository nor the web.
- [Write an angle](extending/angle.md): a question of your own for the reviews.
- [Write a guide](extending/guide.md): how your team plans or builds.
- [Write a maintenance routine](extending/routine.md): a small piece of work, on its day.
- [Write a convention](extending/convention.md): the checks of another tool or language.
- [Run in another environment](extending/environments.md): a container or another machine.
- [Add a client](extending/client.md): use `wl` from another one.
- [Add a code host](extending/code-host.md): one that is not GitHub or GitLab.

## Contributing

- [Find your way in the code](contributing/code.md): its layers, and where each decision is made.
- [Write documentation](contributing/documentation.md): how these pages are written, with a template for each kind.
- [Publish a version](contributing/publishing.md): the steps of the maintainer, and what to do when one fails.
