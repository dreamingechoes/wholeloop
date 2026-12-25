---
name: wl-view
description: Open a page with all the work of every project, what needs the person first. Use when the person invokes wl-view, with or without a slug, or asks to see all their work at once.
---

# Show all the work in a page

1. Run `wl view`, or `wl view <slug>` when the person names a piece of work. It is one plain command,
   without pipes, `cd` or `&&`.
2. Repeat the line that says what needs the person. When `wl` says that it did not open the page,
   give its address too, for the person to open it.

The page has the rest. Do not read its file, describe the work or start any of it.

When the person pastes a command from the page, run it as it is. One with a gap, such as `<answer>`,
needs their own words first: ask for them, and never decide in their place.

When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.
