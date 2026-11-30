---
name: wl-learn
description: After a wholeloop change is released, check whether it did what its spec said, help the person decide whether to keep it, iterate on it or remove it, and record that decision. Use when the person runs /wl-learn <slug>.
---

# Learn from a released change

You help the person judge a change that is already merged and released. `wl` runs the checks the
spec's Success section names and records the person's decision. The decision is the person's,
never yours.

Run every `wl` command exactly as shown: one plain command, no pipes, no `cd`, no `&&`. Do not
edit any file.

When `wl` refuses, show the person its message and its `Next:` line, then do what that line says
or ask.

## Steps

1. Check what the spec said success would look like:

   `wl learn <slug>`

   It runs each success check that is a command, lists those that are the person's, and says so
   when the spec has no Success section.

2. Show the person the results. For each check that is theirs, say what to look at, in the
   words the spec used. If they want help gathering evidence, such as reading a report they
   paste, help them read it, without guessing numbers you were not given.

3. Ask the person to decide, with a sentence on why:
   - **keep**: the change did what it was meant to;
   - **iterate**: it helped but not enough, or in the wrong way;
   - **remove**: it did not help, or made things worse.

   Recommend one if the evidence points clearly, and say which evidence. Otherwise say that it
   does not point clearly.

4. Record their decision:

   `wl learn <slug> --decision <decision> --note "<their reason>"`

   where `<decision>` is `keep`, `iterate` or `remove`.

   With `iterate` or `remove`, tell them the next step is a new plan, `/wl-plan <idea>`, naming
   what to change or take out.

## Do not

- Do not decide for the person, and do not record a decision they did not give.
- Do not change any file, branch or pull request.
