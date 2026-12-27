<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Give a policy and try it first**

# Give a policy and try it first

You will have written down what `wl` may decide without you, up to where and until when, and seen it act before it does.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Choose how far it goes](#choose-how-far-it-goes)
- [Try it](#try-it)
- [Give it](#give-it)
- [See what it did, and end it](#see-what-it-did-and-end-it)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- The checks of the project pass. `wl setup --try` proves it.
- You are in your own terminal, or you answer in the session of your client. [Nobody else can give a
  policy](../reference/decisions.md#where-you-can-decide).
- For `--review angles`, as in this page, you have [a minimum](angles.md#hold-a-build-back-until-it-is-good-enough):
  `wl config set review-minimum 8 --user`.

## Choose how far it goes

```mermaid
flowchart LR
  spec[spec]:::think --> result[result]:::make
  result --> draft[(A draft)]
  draft --> ready[ready]:::ship
  ready --> merge[merge]:::ship
  merge --> release[release]:::ship
  release --> expose[expose]:::ship
  expose --> learn[learn]:::learn
  you{{Any point that you leave out waits for you}} -.- draft
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
  classDef learn fill:#fef3c7,stroke:#b45309,color:#451a03
```

Each box is a point where somebody decides. `--points` names the ones that the policy decides, and `--until` says where it
ends:

| You want | `--until` | `--points` | More |
| --- | --- | --- | --- |
| Drafts to review in the morning | `draft` | `spec,result` | This page |
| Pull requests that are ready | `ready` | and `ready` | [Merge with nobody there](merge-alone.md) |
| Changes that are merged | `merged` | and `merge` | [Merge with nobody there](merge-alone.md) |
| Changes that people have | `released` or `exposed` | and `release,expose` | [Release with nobody there](release-alone.md) |
| Also to decide on their numbers | `learned` | and `learn` | [Release with nobody there](release-alone.md) |

Start with a draft. Some decisions [always stay with you](../reference/decisions.md#what-each-decision-needs), such as a PRD
or a message to people.

## Try it

`wl policy rehearse` takes the same options and runs that policy in an invented project, with your settings. It meets what a
real project only meets by accident: a task that is closed halfway, a grant that is revoked, an answer that is lost.

```text
$ wl policy rehearse --until draft --points spec,result --review angles
An invented project, with your settings. Nothing of yours is changed.
  A task from the queue to the end of the grant          one draft
  The plan leaves out something that the task asks for   stopped, nothing published
  The grant is revoked during a turn                     stopped, nothing published
  Somebody that you do not trust writes the task         not started, and you would be told
  The answer to the draft is lost                        one draft
…
5 of 5 as it should. 6 s, no model used.
Give it with: wl policy grant --until draft --points spec,result --review angles
```

Nothing of yours is changed and no model is used. When something is not as it should, it says which point to leave out. A
trial does not prove that your real services behave like the invented ones.

Your team can ask for a good trial before any grant that goes further than a draft:

```sh
wl config set policy-rehearsal require --shared
```

## Give it

```text
$ wl policy grant --until draft --points spec,result --review angles
It ends at draft, on 2026-12-14. Points: spec, result.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
…
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
…
```

You read it and type `yes`. An empty answer gives nothing. These are the limits that you can change:

| Option | What it limits |
| --- | --- |
| `--kinds fix,docs` | The kinds of change |
| `--paths src,test` and `--forbid` | The files |
| `--attempts`, `--max-diff` | The tries and the size of each change |
| `--runs`, `--tokens`, `--hours` | How much for each run and for each day |
| `--expires 14` | The days, seven without it and thirty at most |
| `--preset overnight` or `week` | All the limits at once |

A path includes what is inside it. Put the tests there too, because a fix needs one.

| Preset | For each change | For each day |
| --- | --- | --- |
| `week`, without another | 3 attempts, 300 lines, 24k output tokens, 1 hour | 4 runs, 64k output tokens, 4 hours |
| `overnight` | 2 attempts, 150 lines, 16k output tokens, 30 minutes | 2 runs, 24k output tokens, 2 hours |

An option that you write wins over its preset. Nothing limits the hours of the clock: to work only at night, start
`wl factory --watch` in the evening and run `wl factory stop` in the morning. After a stop, `wl factory start` comes first.

[`wl policy`](../reference/commands/policy.md) has all of them. `--preview` shows it and gives nothing.

## See what it did, and end it

| You want to | Command |
| --- | --- |
| See its limits and what is used | `wl policy show` |
| See each decision with its evidence | `wl policy report` |
| Replace one of its decisions with yours | `wl policy override <slug> <point> --note "<why>"` |
| Give it more days | `wl policy extend --expires 7` |
| Change its limits | Give it again. The new one takes the place of the old one |
| End it now | `wl policy revoke` |

## What can go wrong

| Message | What to do |
| --- | --- |
| `Nobody could be asked here…` | Run it in your own terminal |
| `A review by angles can count only when it has a minimum, and this repository has none.` | Set `review-minimum`, then grant it again |
| `The settings of this repository leave … with a person (policy-person).` | Your team keeps that point. Leave it out |
| `A grant that goes further than a draft needs a good trial here (policy-rehearsal), …` | Run the trial that the message names |
| `The policy does not allow changes to ….` | The change needs a file outside `--paths`. Do that part yourself, or grant it with that path |
| `The policy does not cover … work.` | That kind is not in `--kinds` |

## Next

- [Let a change go on alone](run-alone.md), one at a time
- [Take tasks from a tracker](queue.md), many of them

<!-- navigation: npm run docs writes it -->

---

[← Stop, drop or clean up](stop.md) · [All the pages](../pages.md) · [Let a change go on alone →](run-alone.md)
