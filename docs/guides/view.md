<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **See all your work in a page**

# See all your work in a page

> **In short.** `wl view` opens a page in your browser with the work of all your projects. What needs you is first, and
> each thing has the command that answers it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Open it](#open-it)
- [Work: what needs you, and everything else](#work-what-needs-you-and-everything-else)
- [One change: its question, its evidence and its story](#one-change-its-question-its-evidence-and-its-story)
- [Results: whether it was worth it](#results-whether-it-was-worth-it)
- [Factory: what it did without you](#factory-what-it-did-without-you)
- [Share the proof of a change](#share-the-proof-of-a-change)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have more than one change, or more than one project, and you want to see everything at once. It is also a good way
to show somebody how a change was proven.

It is a file in your computer. It sends nothing, needs no server and cannot change anything: you copy a command from it,
and you run it.

## Open it

| Claude Code | Codex | OpenCode | In a terminal |
| --- | --- | --- | --- |
| `/wl-view` | `$wl-view` | `@wl-view` | `wl view` |

`wl view clear-dates` opens it at one change. The page is a picture of that moment, and it says when it was made. Run it
again to have a new one.

![A recording of wl view with invented projects: what needs the person, a question of one change, the results of the released ones and what the factory did](../images/view.svg)

At the top there are three parts: **Work**, **Results** and **Factory**. On the left are your projects, each with how
many things need you.

## Work: what needs you, and everything else

![The list of all the work with invented projects. What needs the person is first, and each line says the project, the step and since when](../images/view-work.png)

Each line is a piece of work, with its project and its step. What waits for you is first. **To find one**, choose its
project on the left, use the filters above the list, or write part of its name in *Find work*.

## One change: its question, its evidence and its story

![One change that waits for the person: its question with the command that answers it, its steps, how each criterion is proven and what happened](../images/view-change.png)

Choose a line, and the change opens beside the list:

- **Recorded work** follows each round of the change. The dot marks the current phase. A round
  names its readers, what sent it back and its token count when known. Open `wl flow <slug>`
  for the same record in the terminal. Older changes can have only the five steps and the story.
- **Why it waits**, and **what you can do**. Each answer has its command.
- **What it has to do, and how it is proven**: every criterion, and what was seen.
- **Its reviews**, with what was found and what happened with it.
- **What happened**, day by day, and **what it cost**.

### Answer from there

1. Press **Copy** beside the answer that you want.
2. Paste it in your terminal, or in the conversation of your client.
3. If it has a gap, as `<answer>`, write your words in it.

A command from the page knows which project it is for and what you had seen, so it works from any folder. If the work
went on meanwhile, it does nothing and says it.

## Results: whether it was worth it

![The results with invented changes: two helped, one did not and one is not known yet, each with its number before and after. Below them, a goal with three attempts](../images/view-results.png)

Each released change has its number before and after, and what you decided. Below are your [goals](goals.md), with how
far each attempt got.

## Factory: what it did without you

![The factory with invented work: how much of its limits is used, its turns during the night and the task that stopped](../images/view-factory.png)

What it did in the last day, what stopped and why, and how much is left of the limits that you gave it.

## Share the proof of a change

The page is for you: it has paths of your computer. To show one change to somebody else, write a page only for that:

```sh
wl view clear-dates --to clear-dates.html
```

It says what was asked and how each thing was proven, without your paths or your names. Whoever gets it can check it
against the repository. [Send the proof of a change](proof.md) has all of it.

## Situations that you will meet

**You are on another computer, through a terminal.** `wl view --no-open` writes the page and prints where it is. Copy
the file, and open it where you have a browser.

**The page says something that is not true any more.** It is a picture of a moment. Open it again.

**A project does not appear.** The page only has projects where `wl` has recorded something. One whose folder moved is
marked: `wl repo moved <old-path>` links it again.

**You work at night.** The button at the top right changes to dark, and your browser remembers it.

## Questions

**Can I answer in the page itself?** No, on purpose. A page in a browser cannot prove that it was you. A command in your
terminal or in your client can.

**Can I leave it open on a second screen?** Yes, but it does not change by itself. For something that tells you,
[have it send you a message](away.md#hear-from-it-without-looking).

**Can a script read it?** Not the page. `wl view --json` gives the same as data.

| When it says | Do this |
| --- | --- |
| `No work is named ….` | Look for the name with `wl status --all` |

**Related:** [Follow the work](follow-the-work.md) · [Send the proof of a change](proof.md) ·
[`wl view`](../reference/commands/view.md)

<!-- navigation: npm run docs writes it -->

---

[← Follow the work](follow-the-work.md) · [All the pages](../pages.md) · [Work towards a goal →](goals.md)
