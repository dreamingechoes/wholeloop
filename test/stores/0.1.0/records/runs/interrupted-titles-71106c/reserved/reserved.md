# Reserved checks of interrupted-titles

Whoever builds this change is never told what is here. It only learns the rule that failed.

Write one rule in each line, as the criteria of a spec, with the command that checks it. The files that a
command needs go next to this one, and it finds them in `reserved/`:

`- [ ] An empty list stays empty — checked by command "sh reserved/empty.sh"`

Use `checked by app command "..."` for one that needs the app running.

## Rules

A model wrote these checks: rehearsed-model another-script. Another reader took away what the task does not ask for.

- [ ] A title with nothing but spaces ends up empty — checked by command "node reserved/blank.cjs"
