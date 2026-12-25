# Choose a measure that means the result

`wl` believes the number and nothing else. When a change can move the number without the result, sooner
or later one will. Look for that change before the person agrees.

## Start from the result

1. Say the result in one sentence, without the solution: "readers on a phone wait less", not "use
   smaller images".
2. Ask who would notice that it is true, and what they would see. That is what to measure.
3. Name the cheapest way to move the number without the result. If you find one, change the measure or
   add a guardrail that would catch it.

| Result | A measure that can be fooled | A better one | Guardrail |
| --- | --- | --- | --- |
| The home page is light | the size of one image | every byte that a first visit downloads | errors in the page |
| The tests are quick | the time of one file | the time of the whole suite, from a clean start | the number of tests |
| The code is easier to change | lines of code | how many files a usual change touches | failing tests |
| People finish the sign-up | clicks on the button | accounts that were used a day later | support requests |

## When it is read

- `Read: on each commit` is for what the files decide: a size, a duration, a coverage, a count of
  warnings. It needs a command that starts from a clean checkout and prints the number. `wl` runs it
  on the files of the commit, and never on the ones that the person has open.
- `Read: after each release` is for what people do: visits, sign-ups, errors, cost. A command, a tool
  or a person can give it. Each attempt waits for its reading, so it is slow. When a number of the code
  leads to the same result, prefer it, and say that it is an assumption.

## The number

- It is one number. A mix of several with weights moves, and nobody can say why.
- The command prints the number and its unit, such as `412 KB`, or `--value` finds it in what it prints.
- The target uses one of these forms: `at most 200`, `at least 80%`, `down 20%`, `up 10%`. The last two
  compare with the number of the day when the goal is agreed.
- It does not depend on the hour, the network or what else the machine is doing. `wl` reads it three
  times and says when the same files give numbers that are too far apart.

## The smallest gain

It is what makes a change worth its review and its upkeep. It has to be larger than the noise. A good
start is a tenth of what is left: for 412 KB and a goal of 200, about 20.

## Guardrails

Add one for each thing that the person would be angry to lose: errors, tests, access, another number.
The checks of the project run for every attempt already, so they need no line here. A guardrail has to
hold today. Most goals need one or two.

## Limits

- `Attempts`: three to five. A goal that needs more usually hides a decision that nobody took.
- `Until`: a day on which the person will look at it, and not a wish.

## What to bring to the person

The measure, how it could be fooled and what stops that, the number of today, and the least that is
worth a change. Say what you assumed.
