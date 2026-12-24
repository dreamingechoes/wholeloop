# Asking each source with its own reader

Read this when `wl discover start` printed `Angles:`, or when the person asks for several angles.
`wl` starts one reader for each angle, all at the same time. An angle is one question for one source.
You choose the questions and write the brief, and the readers do the reading.

## Propose the angles

Split the question of the person by what each source is the best place to answer. One angle for each
source that matters is right, and two for one source only when they are different questions. Three
good ones beat six. Record each one:

`wl discover angle <slug> <name> --source <source> "<question>"`

- The name is one or two short words, such as `code` or `weekly-use`.
- The source is one of the printed `Sources:`, by its name.
- The question stands alone: its reader sees it, the question of the person and no other angle. Name
  the feature, and ask for all that the source can say about it instead of one number:
  `Who reaches the limit of an export, how often, and by how much?`

An angle under `Angles:` with `in every research` is already in. Decide the ones that say `only`:
take one up with `wl discover angle <slug> <name>`, or leave it out with `--skip "<why>"`.

Show the person the list from `wl discover angle <slug>` in one short message, and go on in the same
turn unless they asked to see it before. Recording an angle again with another question replaces it.

## Run them

`wl discover run <slug>`

It can take several minutes, so give it thirty to finish. It prints what each source said, with its
`Source:`, and what a second reader found when it went back to the findings that matter.

- `Your session asks`: ask that source yourself, as the research guide says. A person is asked in one
  message, with their questions together.
- An angle without an answer: run the same command once more, which asks only what is missing. If it
  fails again, go on without it. Never answer it from memory.
- When the answers open a question that would change the result, record one more angle and run it.
  Otherwise write.

## Write the brief

Write it from the printed findings, as the research guide says for every brief.

- Keep the words after `Source:` as they were printed. `wl` compares them with what each reader
  recorded, and refuses a finding that nobody returned.
- Leave out what adds nothing to the answer. Do not join two findings from different sources in one.
- A finding with `unsupported` cannot support the answer. Use what its note says, or leave it out.
  `wl discover finish` marks it if you keep it.
- When two sources disagree, say so in the answer, with both.
- A finding that was `unchecked`, or read once, can support the answer. Say how sure that makes it.

`wl discover finish` adds to Unknowns each angle without an answer and why. A source under `Required:`
has to answer first. When it cannot, tell the person: only they can finish without it.
