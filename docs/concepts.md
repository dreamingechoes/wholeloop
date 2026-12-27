# Concepts

wholeloop accompanies a change from the first question to what the team learns after it ships.
A person's judgment remains central while deterministic commands record what actually happened.
The [steps](README.md#the-steps) take a change there, and a [policy](guides/policy.md) says which
decisions a person delegates.

## Principles

1. **Observed results.** A passing check recorded for a tree is evidence. A statement that the
   implementation works is a claim until the repository's checks run.
2. **Visible decisions.** A person sees a spec before approving it, sees the checked result
   before a result approval where required, and sees measured evidence before widening a rollout.
   A personal policy can cover particular decisions within the limits the person grants.
3. **Few calls.** The CLI detects checks, records attempts, builds commit messages and prepares
   pull requests. The skills spend their context on the work that needs judgment.
4. **Plain documents.** A spec, a brief or an initiative is Markdown, edited using normal tools.
   The CLI owns its event records and can present them as JSON to other consumers.
5. **Client-neutral core.** A client adapter supplies installation, invocation and session
   reading. The skills and the commands have the same meaning across clients.
6. **The repository leads.** If the project has its own check commands, branch naming pattern,
   pull request template or guidance, those govern the work. The CLI records which sources applied.
7. **Measured use.** A fixture smoke exercises a real client; a trial uses real work. The
   recorded time, tokens, checks and decisions describe what happened.
8. **Preferences and guarantees.** Teams may choose checks, approval levels and branch patterns.
   The exact checked tree, repository hooks and recorded evidence remain requirements for a commit.
9. **The team's tools.** A recipe or binding connects a tracker, metric reader or flag service
   at a named point. Credentials stay with the tool. A person approves and carries out operations
   that change exposure or deliver messages to people.

## Glossary

### Target repository

The Git project where a change is being made. It supplies its checks, settings, templates and guidance.

### Phase

A part of the loop, such as Discover, Define, Build, Review, Release or Learn, that can also be used independently.

### Step

A specific action in a phase, such as checking a plan, running a build's checks or preparing a release.

### Run

A record of one piece of work moving through the phases. It has a stable run identifier, a slug and events.

### Slug

A short English name for work, such as `collapse-title-spaces`, two to five words in kebab-case.
It helps name the work folder and branch.

### Event

An append-only record of an observed result or decision, such as a passing attempt or a spec approval.

### Store

The per-user wholeloop state directory. It holds run records and personal configuration. `wl doctor`
prints its location; `wl status --json` exposes the recorded state.

### Work folder

The directory of one piece of work, with its working documents and related artifacts. It is in the
person's own folder, or in the repository when they
[choose that layout](reference/files.md#where-everything-lives). `wl open <slug>` prints it.

### Worktree

A separate Git checkout for a plan or build, allowing the person's checkout and independent work to remain available.

### Client

The coding tool that hosts a model and invokes the shared skills, such as Claude Code, Codex or OpenCode.

### Adapter

A client-specific module that supplies invocation, skill installation locations, permission guidance and session evidence.

### Skill

A short instruction document in Agent Skills format. The client loads it when invoked and it calls
`wl` for deterministic work. A repository may also have skills of its own.

### Session

A client's conversation and recorded tool use. When readable, its records supply evidence of a person's answer and cost.

### Brief

The output of Discover: a researched question, its evidence, the answer and what remains unknown.

### Problem

A framed opportunity with an owner, evidence and a success measure, ready for a decision to go, hold or drop.

### Spec

The document for a change, `spec.md` in its work folder. It contains the goal, context,
acceptance criteria, exclusions, checks and open questions.

### Acceptance criterion

An observable condition that the change must satisfy. It names how it is checked, such as a test,
a command or a person's observation.

### Check

A repository command that runs against the project's files and produces an observed result.

### Attempt

One recorded execution of a build's checks and criteria. A build limit bounds how many attempts it can take.

### Baseline

A recorded observation before a change, such as the base check result or the metric value used for comparison.

### Decision point

A place where the person's approval, a permitted policy decision or an explicitly recorded choice is required.

### Approval

A recorded decision on the particular document or checked result that was shown. Changing that evidence can require a new approval.

### Initiative

Work larger than one change, with an approved PRD and a set of slices that can be planned, built and reviewed separately.

### PRD

A product requirements document holding the problem, hypothesis, audience, goal, acceptance, measurement plan, rollout and slices.

### Slice

A change delivering part of an initiative, with its own spec and dependencies on other slices where necessary.

### Scope

A part of an initiative that is released, measured and decided on its own, with its own flag, metrics and slices.

### Pull request

The code host's proposed merge. It carries the change, observed checks, review information and the spec.

### Review finding

An identified problem in a change that needs attention before accepting the result.

### Integration point

A named place where the loop needs data or a prepared action, such as `metric.signups` or `tasks.queue`.

### Channel

How a point obtains its value or artifact: a command, client tool, repository skill or person.

### Binding

The configured association of an integration point with a channel and source.

### Recipe

A named set of bindings and optional detection indicators that a person can apply together.

### Evidence label

The recorded origin of a value or artifact, such as observed, declared by the person or prepared by repository skill.

### Success check

A condition of the spec that measures the real outcome before or after release. It may use a preview or a production observation.

### Measurement plan

The approved metrics, pinned definitions, baselines, targets and timing used to judge a change or an initiative.

### Rollout

A sequence of exposure steps, criteria and recorded decisions that widen, hold or roll back a release.

### Checkpoint

A scheduled observation after release, such as D+7, when the recorded outcome informs the next decision.

### Lesson

A recurring finding from recorded runs proposed as a change to the work's guidance or checks. Adoption and effectiveness have their own evidence.

### Policy

A personal, expiring authorization that covers named decisions in one repository, with limits on work, paths, attempts, cost and endpoint.

### Endpoint

The boundary a policy permits a run to reach, such as a checked commit, draft pull request, ready pull request or integration branch.

### Factory

A controller that takes eligible tracker items, starts isolated runs and advances them under the repository's policy.

### Watch

A factory that repeats its pass over the queue until the policy ends or the person stops it.

### Parked run

A factory run that stopped for the person. It frees its place for other work and resumes only with the person's answer or their own command.

### Headless turn

A bounded invocation of a client's native model session for a single recorded step, with its permitted commands and paths. The pull request step has a turn in the record too, but `wl` runs it without a model.

### Cost

The time, tool calls and tokens recorded from the client's native session and the CLI's observed step times.

### Work type

The Conventional Commits type chosen for a change, such as `fix`, `feat` or `docs`.
It is part of the repository's branch pattern and commit subject.

### Tree

A Git fingerprint of the files that would be committed. A recorded check binds its result to a tree,
so a changed file needs another check before a commit.

### Result

The implemented change and its recorded checks and criterion results. A result approval is a decision
on that checked tree.

### Verification level

The repository's choice of how far verification goes beyond the checks `wl` records: criteria,
standard or thorough.

### Setting

A declared preference in repository or personal configuration, such as approvals, branch pattern or
attempt limit. Repository guidance may require an approval that a personal setting would waive.

### Scope

Where a choice applies, such as a user's client installation, one repository, or the paths covered
by a policy.

### Permission rule

A client's declaration allowing particular tool calls, such as plain `wl` shell commands. A refusal
is a recorded stop that the person can resolve.

### Kept check

A check from released work retained as regression evidence for a later change to the same files.

### Confirmation

A person's recorded observation of a specific acceptance or Success criterion or external value.

### Metric

A defined number and optional unit read at a named point, with its source and comparison baseline.

### Flag

A project's feature-flag identifier used to control a rollout.

### Exposure

The observed fraction of actors or traffic that receives the change, expressed as a percentage.

### Preview rehearsal

A Success check run against the preview before the merge, preserving its result and source as evidence.

### Integration branch

A named branch where a policy can collect reviewed changes before the person reviews and merges the integration pull request.

### Prepared action

A command or artifact written for the person to carry out, such as a flag change or communication draft.

### Budget

The permitted output tokens or elapsed time of a research, plan, run or day, measured from the recorded costs.

<!-- navigation: npm run docs writes it -->

---

[← Getting started](getting-started.md) · [All the pages](README.md) · [Research a question →](steps/research.md)
