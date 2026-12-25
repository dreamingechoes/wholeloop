---
about: Planning with worked examples, for a model with room to read them
extends: standard
---

# Planning in more depth

The rules above decide. What follows shows how to reach them in a large codebase, with examples.

## Look around before you write

Go from the outside in, and stop when the answers stop changing the spec:

1. **Where it enters.** Find the route, command, job or event that a person would name. Search for a word that they
   see on the screen or in the output, not for the name you would give to a function.
2. **What it passes through.** Follow the call from there to where the data is read or written. Note each file and
   the function in it.
3. **Who else uses it.** Search for the callers of what will change. A rule with four callers is a different change
   from a rule with one.
4. **What already does it.** Search for the noun and for the verb: `round`, `amount`, `format`, `cents`. A project often
   has the rule under another name.
5. **How it is tested.** Open the test next to each file. Its names show which behaviour somebody wanted to keep.

Write in Context what you found: "`total()` in `src/cart.js` adds the lines, `money()` in `src/format.js` rounds, and
three pages use both". It saves the build the same search and lets the person see a wrong assumption.

## From a wish to criteria

Take one sentence of the idea and ask four questions: what goes in, what comes out, what can be missing, and what
must not change.

*"Let people import their contacts from a file."*

| Question | Criterion |
| --- | --- |
| What goes in and comes out | A file with 3 valid rows adds 3 contacts and says `3 imported` |
| What can be missing | A row without an address is left out, and the result names its line |
| What can be wrong | A file that is not UTF-8 adds nothing and says why |
| What must not change | A contact that exists with the same address keeps its notes |
| How large it can be | A file with 10,000 rows writes to the database once for each 500 rows |

Five criteria, each one with a value that a test can compare. The sentence had none of the last four.

## Criteria that look good and prove nothing

- *"The import is robust."* Nobody can fail it. Name what goes wrong and what happens then.
- *"Uses a batch insert."* It says how. Say what somebody can measure: how many writes for how many rows.
- *"All existing tests pass — checked by command `npm test`"* as the only criterion of a fix. It was true before
  the change too. One test has to fail without it.
- *"Works in every browser — checked by the person."* It is a day of work in one line. Name the width, the theme
  and the page.
- *"The message is correct — checked by test."* Correct according to whom? Write the message.

## When there is more than one way

Name in Context the ways that you considered, each one in a line with why it lost. Write the spec for one of them.

> Considered: rounding each line, which loses a cent in long orders; rounding in the database, which the preview
> cannot use. Chosen: rounding the total once, as `money()` already does.

If the choice changes what a user sees, costs money or cannot be undone, ask before you write.

## How large it should be

Signs that it is two changes: the Goal needs an "and"; a part of it could be released alone; two groups of criteria
touch different files; or you need a migration and a new screen. Split it, and say which part goes first and why.

Signs that it is too small to stand alone: its only criterion is a rename, or nobody would notice it without the
next change.

## Read it as the one who builds it

Before you finish, read the spec from the top as if you had not been in the conversation:

- Could you open the right file without searching for it?
- For each criterion, do you know the exact input and the exact result?
- Is there a word with two meanings, such as "recent", "large" or "active"? Give it a number or a rule.
- Does Out of scope answer the first thing you would be tempted to add?
