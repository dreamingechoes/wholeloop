# How we work here

- A command returns `{ ok: true, ... }` or `{ ok: false, reason }`. It never throws for something that a person typed.
- Time comes from `context.now()`, so a test can choose it. No command reads the clock of the machine.
- Every command is registered in `src/commands/index.js` and has a line in `docs/commands.md`, both in alphabetical order.
- A test is next to its file and says what a person notices.
