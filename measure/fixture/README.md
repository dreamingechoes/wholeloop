# Task titles

A tiny module that normalises task titles. Run `npm test`.

`node server.js` serves the task list on `$PORT`: `POST /tasks?title=<title>` adds a task and
`GET /tasks` lists them, with each title normalised.
