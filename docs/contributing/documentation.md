<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Contributing](../pages.md#contributing) › **Write documentation**

# Write documentation

How these pages are written, so that a new one reads like the rest.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Where a page goes](#where-a-page-goes)
- [How to write it](#how-to-write-it)
- [Examples](#examples)
- [The pages of the commands](#the-pages-of-the-commands)
- [The pages of the skills](#the-pages-of-the-skills)
- [A list, a table or a diagram](#a-list-a-table-or-a-diagram)
- [The README and its images](#the-readme-and-its-images)
- [A step](#a-step)
- [A guide](#a-guide)
- [A story](#a-story)
- [A reference](#a-reference)
<!-- end of the contents -->

## Where a page goes

| It answers | Folder | Example |
| --- | --- | --- |
| What a step does, and how to use it | `steps/` | [Plan a change](../steps/plan.md) |
| How to get one thing done | `guides/` | [Take tasks from a tracker](../guides/queue.md) |
| What exactly something takes, prints or decides | `reference/` | [Settings](../reference/settings.md) |
| How to connect or add something | `extending/` | [Write a recipe](../extending/recipe.md) |

A rule that nobody needs in order to use a step goes to the reference. One that is only true inside the
code goes to a comment there.

Add the page to [the list of pages](../pages.md), in its part, with one line. Its place there is its
place in the order of reading. [The index](../README.md) only has what people look for first. Then run:

```sh
npm run docs
```

It writes where the page is at its top, its table of contents, the links at its end and the generated reference.

## How to write it

- **Start with what the reader gets.** The first line says it, before any detail.
- **Write to one person**, as "you", in the present, with short sentences and common words.
- **Say one thing in each paragraph.** When it holds several rules, it is a list or a table.
- **Name things as [the concepts](../concepts.md) do**, and always in the same way.
- **Say what happens when it goes wrong**, with the message that appears and what to do.
- **Link instead of repeating.** A rule that is written twice is soon two rules.

The gate looks at what can be counted:

| What | Limit |
| --- | --- |
| A page, without what `npm run docs` writes in it | 300 lines |
| A paragraph, or an item of a list. Tables and code do not count | 80 words |
| A page that is not in the list | None |
| A link or an anchor that does not exist | None |
| A link of a form or of the text for pull requests that is not complete, or leads to a file that is not there | None |
| A step or a guide without one of its parts, or with them in another order | None |
| A message in **Questions** or **What can go wrong** that `wl` does not have. Write `…` for the part that changes | None |
| An example of a step or a guide that the command does not print | None |
| The boxes of a diagram | 12 |
| A shape or a colour that has no meaning below | None |

## Examples

- **Run every example of a terminal**, and copy what it printed. Write `…` for what you leave out.
- **Show the command and its answer together**, in a block of `text` where the command starts with `$`.
  A block that somebody copies is `sh`, and has only commands. A comment after one goes to the command in some shells,
  such as zsh, so explain it in the text.
- **Say which client an example is from**, and that the words of a model change from one time to another.
- **Invent the project.** Use a list of tasks, a shop or a newsletter. Never use a real person, company or address.

The examples of the steps and the guides run in the invented project of `test/docs/examples.test.ts`, or of
`alone.test.ts` when a policy works in it. Add the command to a scene there, run `npm run docs:examples` and copy its text
from `docs/reference/examples.json` or `alone.json`. One that is too slow for
that goes in `BY_HAND`, with the reason.

## The pages of the commands

Each page of `docs/reference/commands/` has two authors, and `npm run docs` keeps the work of both:

| Part | Who writes it |
| --- | --- |
| Its usage, its options with what each one decides, and its codes | The code. Change the text beside the command |
| What the command is for, when to use it, what to ask in a client and in a terminal, and when to use each option | You, in the page |

A new command gets a page with `…` where your text goes, and the gate fails until none is left.

The examples run in the same invented project as the rest, with a script in place of the model. When an output changes and
you meant it, write them again:

```sh
npm run docs:examples
```

The gate also fails for an option without an explanation, a setting without its row and an example that prints
something else.

## The pages of the skills

Each skill has a page in `docs/reference/skills/`, in this order:

1. **In short:** what it does and what it leaves, and how to call it in each client.
2. **Three ways to ask.** Each one is a request that somebody would write, and what it does with it.
3. **What it asks you**, and why it needs to know.
4. **What it leaves**, and **what it never does.**

## A list, a table or a diagram

| Use | When |
| --- | --- |
| Numbered steps | The order matters |
| A list | The parts have no order, and each one needs a sentence |
| A table | Every row answers the same questions |
| A diagram | The reader has to see what goes back, waits or splits |

Diagrams are written in Mermaid, inside the page. Each one shows one idea, with a dozen boxes at most. The
same shape always means the same:

| Shape | Meaning |
| --- | --- |
| Rounded box | A model works |
| Box | `wl` does or checks something |
| Hexagon | A person decides |
| Cylinder | Something that is kept |

Colours are only for the phases, and the text says the same without them:

| Phase | Colour | Class |
| --- | --- | --- |
| Research, frame and plan | Blue | `think` |
| Build and review | Violet | `make` |
| Pull request and release | Green | `ship` |
| Learn | Amber | `learn` |

```mermaid
flowchart LR
  plan(Write the spec):::think --> approve{{You approve it}}
  approve --> build(Build it):::make
  build --> check[wl runs the checks]
  check -- failed --> build
  check -- passed --> store[(The record)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
  classDef learn fill:#fef3c7,stroke:#b45309,color:#451a03
```

Copy those `classDef` lines, so that a page looks like the rest in the light theme and in the dark one. A box without a
phase takes the first of them. When a diagram is wider than the page its text gets small, so write `flowchart TB` for more
than five boxes in a row.

## The README and its images

The README is also the page of the package on npm, which shows no Mermaid and has no folder beside it. So it has its own
rules, and the gate looks at the page inside the package:

- **350 lines and 80 words in a paragraph**, at most. It has one complete example, and any other goes to its page.
- **It has no recording of a terminal.** What moves is what people remember, and it shows one command and not the idea.
- **Its diagrams are SVG files** in `docs/images`, written by hand. They have the colours of `wl view` and a background of
  their own, because one image has to be read on a light page and on a dark one.
- **Each image says what it shows** in its text, for whoever cannot see it.
- **Write relative addresses.** `npm run pack` makes the file that npm publishes from a copy, where each address is complete
  and has the tag of the version. Nothing changes in the repository.

The images that move are recordings of `wl`. After you change what they show, make them again:

```sh
npm run record -- setup
npm run record -- view
```

The words are the ones that `wl` prints. The times are not, because a person reads more slowly than `wl` works. The last
one needs Chrome or Chromium.

## A step

Show it as somebody does it for the first time, and not as a machine works. [Plan a change](../steps/plan.md) is the model.

````markdown
# <What you do, as an order>

> **In short.** <What goes in, what comes out and what waits for the person.>

<The four parts of the loop, with this step in bold.>

## Why this step exists

<What goes wrong without it, then **Use it** and **Do not use it**.>

## Do it

### 1. <What the person does first>

| Claude Code | Codex | OpenCode |
| --- | --- | --- |

### 2. <One heading for each moment: what you write, what it asks and why, what you see, what each answer does>

## What it leaves

<Each part of the file or of the record, with a short sample.>

## Situations that you will meet

**<What happens.>** <What it means, and what to do.>

## From a terminal

<The same without a client, with what is printed, and a link to all the options.>

## Make it yours

| You want | Do this |
| --- | --- |

## Questions

**<A question, in the words of the reader>** <The answer.>

| When it says | Do this |
| --- | --- |
````

What a model says in a page comes from a real session in an invented project. Say which client it was, and that you cut some
lines.

## A guide

The pages about extending `wl` have the same form.

```markdown
# <The task, as an order>

> **In short.** <What you will have at the end, and what it needs from you.>

## When you want it

<Who needs it and when, and who does not.>

## <Each part of the task, as an order>

<What you write, what it prints and what it means.>

## Situations that you will meet

**<Something that happens.>** <What it means, and what to do.>

## Questions

| When it says, or you ask | What to do |
| --- | --- |

**Related:** <Two or three links.>
```

## A story

A story follows one person from the start to the end of something, in the invented project. It explains why at each
moment, and links to the pages that have the rest.

```markdown
# <What the person gets>

> **In short.** <Where the story starts and where it ends.>

## <Each moment, in its order>

<What happens, what the person writes and what `wl` prints.>

> **You decide.** <What it asks, and what each answer does.>

**To go on:** <Two or three links.>
```

Each story is also a case of `test/docs/stories.test.ts`, or of `alone-stories.test.ts` when a policy works in it, which runs
its commands in that order. What `wl` prints in the
page comes from there, so a story cannot promise something that does not happen.

## A reference

```markdown
# <The name of the thing>

<One line: what it has, and for whom.>

## <Each group, by what it decides>

| Name | Values | Without it | Who can set it |
| --- | --- | --- | --- |

<An example under the table, when a value is not obvious.>
```

<!-- navigation: npm run docs writes it -->

---

[← Find your way in the code](code.md) · [All the pages](../pages.md) · [Publish a version →](publishing.md)
