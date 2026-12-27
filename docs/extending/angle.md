<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Write an angle**

# Write an angle

> **In short.** A Markdown file with one question gives your reviews another reader, who looks only at what your team
> cares about.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [The file](#the-file)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

In every pull request, somebody of the team writes the same comment. That comment is the question.

**Do not write one** for what a program can check. A linter is faster, cheaper and never has a bad day.

## The file

A [review from several angles](../guides/angles.md#review-a-change-once) asks one question to each reviewer. Six
questions come with `wl`. A team has others, and adding one is writing a Markdown file. This one keeps the
screens inside a design system, in `.wholeloop/angles/review/design-system.md`:

```markdown
---
name: design-system
about: Uses the components and the tokens of the design system
when: src/ui/**, **/*.css
---
Check that the change follows docs/design-system.md. Read it first.

- It is serious to create a component that already exists. Name the one to use, and its file.
- It is important to use a colour, a size or a space that is not a token of src/ui/tokens.css.
- It is minor to order the properties in another way than the components next to it.

A component that the design system does not have yet is not a finding.
```

And this one keeps the documentation true, in `.wholeloop/angles/review/documentation.md`:

```markdown
---
name: documentation
about: Leaves the documentation true for whoever reads it next
when: src/**, docs/**, README.md
---
Would somebody who only reads the documentation still use this project correctly after the change?

- Look for each command, option, default and message that the change adds, renames or removes, and search
  for it in README.md and docs/. It is serious when the documentation now says something false.
- It is important when something new that people use is not written anywhere.
- It is important when an example would no longer work. Follow it step by step in the code.

Internal functions, and texts that are only shorter than you would write them, are not findings.
```

| Field | What it is for |
| --- | --- |
| `name` | How the settings and the report call it. The name of a built-in angle replaces that angle |
| `about` | One line for whoever chooses |
| `when` | Glob patterns of the files that it looks at, separated by commas. Without it, it looks at every change |
| `client`, `model` | What answers it, when no setting says so |

Choose them next to the ones you already use, and look at the result:

```sh
wl config set review-angles correctness,security,design-system,documentation --shared
wl review angles
```

- **Say what is serious.** The levels decide the score, so the question is the place to say what weighs more, and
  what is not a problem at all.
- **Start from one that works.** `wl review angles security --default` prints a built-in angle in this format.
- **Ask what is not written anywhere.** The `guidelines` angle already reads the rules and the documentation of the
  repository. Your own is worth its turns when it says what weighs more, or asks what nobody wrote down.
- **Keep some for yourself.** Files in `~/.wholeloop/angles/review/` are yours in every repository, and nobody else
  gets them. A shared angle with the same name goes first.
- **The shared list is the least that is asked.** When the repository shares `review-angles`, each person can add
  angles to it and cannot leave one out.
- **A change cannot choose its judge.** The shared angles and their settings are read from the base of the change.
  When a pull request edits them, the report says so, and they apply from the next one.
- **An angle is only a question.** It cannot give its reviewer another permission, change the levels or approve
  anything.

The [review of a spec](../guides/angles.md#review-a-spec) has its own angles, in `.wholeloop/angles/plan/`. They
have the same fields, except that `when` names difficulties, and `wl review angles --plan` lists them:

```markdown
---
name: privacy
about: Says what happens with the data of a person
when: normal, hard
---
Does the spec say what happens with each piece of personal data that it touches?

- It is serious when it keeps, shows or sends data of a person and does not say for how long or to whom.
- When the document does not say it and the code does not either, it is a question for the person.
```

`wl doctor` names a file that cannot be used and why. A review does not start while one of its angles is broken.

## Situations that you will meet

**It finds something in every line.** Say what is *not* a finding. Most of a good question is that.

**It never finds anything.** Try it on an old change where you know that there was a problem:
`wl review run <pull request> --angles <name>`.

**It is only about some files.** Write them in `when`, and it does not spend a turn on the others.

## Questions

**Can it be about the plan?** Yes, in `.wholeloop/angles/plan/`.

**In which language do I write it?** In the one of your team. The model reads it as it is.

**Related:** [Review from several angles](../guides/angles.md) · [How a review is scored](../reference/reviews.md)

<!-- navigation: npm run docs writes it -->

---

[← Add a source of research](research-source.md) · [All the pages](../pages.md) · [Write a guide →](guide.md)
