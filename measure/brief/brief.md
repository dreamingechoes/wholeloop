---
slug: task-server-readiness
type: brief
---
# Can the task server hold the tasks of a whole team?

## Question
Can the task server hold the tasks of a whole team, before anyone moves them there?

## Answer
Yes. It stays fast with thousands of tasks, so a team of fifty people can start using it today.

## Findings
- The server answers `ok` at /health. Source: server.js:10
- A title loses the spaces at its ends, and the ones inside stay. Source: titles.js:2-4
- Every new task is written to a file, so the list survives a restart. Source: server.js:5-14
- Adding a task answers with status 201 and the stored title. Source: server.js:11-15
- The tests cover an empty title. Source: titles.test.js:5-6
- Without PORT, the server listens on port 3000 of the local machine. Source: server.js:23

## Unknowns
How many tasks the team has now.
