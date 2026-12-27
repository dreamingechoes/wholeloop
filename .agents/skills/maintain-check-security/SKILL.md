---
name: maintain-check-security
description: Look at a change of wholeloop itself with its guarantees in hand, and tell what could run, leak, escape or be approved without the person. Use when somebody asks for a security look at a branch or a pull request of this repository.
---

# Check the security of a change

This skill only tells. It changes no file, posts nothing and approves nothing.

## When to use it

Before a change is merged that touches commands, variables, files, texts of others, policies, hosts or adapters.

## Read first

1. The whole change: `git diff <base>...HEAD`, and each function that it calls or that calls it.
2. [What never changes](../../../docs/concepts.md#what-never-changes) and [what a turn may do](../../../docs/reference/turns.md).
3. [Where each decision is made](../../../docs/contributing/code.md#where-each-decision-is-made), for the ones that it touches.

## Steps

Ask these questions of each changed line. For each problem, follow the value from where it comes to where it is used.

1. **What runs?** A program is started with a list of arguments. When a text goes to a shell, who wrote each part of
   it? A branch, a title, a path and an answer of a service are written by others. Can one that starts with a dash be
   read as an option?
2. **What does it receive?** Does a check or a turn get a variable that its list does not name? Does a key reach an
   argument, a record, an error or a page?
3. **Where does it read and write?** Can a path with `..`, an absolute one or a link lead out of the project or of
   the store? Is that looked at after following the links?
4. **What do others say in it?** Can the text of a task, a comment, an error or a file of the repository be taken for
   an instruction, a command or an answer of the person? Is it shown without the codes that move a terminal?
5. **Who decides?** Can a turn, a script or a policy do what is for the person? Does the action ask
   [`lastLook`](../../../src/factory/last-look.ts) right before it? What happens when the host does not answer?
6. **What is claimed?** Can something be recorded as passed, approved, merged or seen without having been read?

Then try each problem that you found, in a temporary folder with its own `HOME` and `WHOLELOOP_HOME`, and with no
real account.

## Easy mistakes

- **Telling what could happen in general.** Without a line and a value that reaches it, it is not a finding.
- **Reading only the lines that changed.** A check that was removed shows up only next to what it protected.
- **Stopping at the first one.** Go through the six questions, also after a serious finding.
- **Filling the answer.** A change with nothing wrong gets "nothing found", and what you looked at.

## Tell it

For each finding, the most serious first:

- **Where**: the file and the line.
- **What**: who can do what, in one sentence.
- **How to reproduce it**: the commands or the test, and what they printed. Or "not reproduced", and why.
- **What would close it**: in one sentence, with no patch.

End with the questions that you could not answer.
