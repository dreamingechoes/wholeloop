# Framing a problem that holds

A frame is the case for doing something, written before anyone wants a particular solution. A
good one is short, says what is wrong and for whom, shows that it is real, and says how anyone
will tell afterwards that it is gone. The person decides on it: go, hold or drop.

## Problem

One paragraph, in the words of the people who feel it. Say what happens today, to whom, and what
it costs them: time, money, trust, a task they give up on. Leave the solution out. "Readers
cannot find older posts on a topic" is a problem; "add tag pages" is a solution, and it closes
the question the frame exists to ask.

## Owner

Two names, roles or groups: who decides whether to solve it, and who feels it. They are often
different, and both matter: the first decides go, hold or drop, the second is who the success
measure is about.

## Evidence

Each item is one finding, with where it comes from after `Source:`, so a reader can check it.

- Good: `Three of the last ten support requests ask how to export a report. Source: the support
  inbox, requests tagged export since March.`
- Weak: `Users want exports.` It has no source, no number and no one who said it.

Sources can be an issue, a metric and its dashboard, a support thread, a page that shows the
problem, a test that fails, or a file and line. The person's own experience counts too: write it
as theirs, `Source: the owner, from running the release last month.` Do not invent a source. When
the only evidence is a hunch, say so; it is a reason to hold, not to go.

## Unknowns

What would change the decision if it were known: how often it happens, whether a workaround is
enough, whether the people who feel it would notice a fix. Write each as a question. Anything you
inferred rather than found goes here, marked as an assumption. "None known." is fine when true.

## Success measure

How anyone will tell, after release, that the problem is gone. It becomes the first line of the
plan's Success section, so it must be something a command or a person can observe.

- Good: `Support requests about exports drop to none in the month after release.` Or:
  `The archive page lists every post of a topic, and its link appears on each post.`
- Weak: `Users are happier with exports.` Nobody can check it.

Prefer a signal that already exists, a page, a count or a request, over one that needs new
tracking. When the only way to tell needs tracking that does not exist yet, say so in Unknowns.

## Deciding

Help the person weigh the evidence against the unknowns. Go when the evidence shows the problem
is real and the success measure is observable. Hold when it is real but an unknown would change
what to do, or when now is not the time; say what would bring it back. Drop when the evidence
does not hold up, or when solving it costs more than living with it. The note says why, in the
person's words: a later reader needs it most for a hold or a drop.
