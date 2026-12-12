// Shared completed PRD fields keep slice fixtures focused on the part each test changes.
export const prdFields = (problem: string, acceptance: string) => `## Problem
${problem}

## Hypothesis
Completing the linked changes will address the problem.

## Who it is for
People using this part of the project.

## Acceptance
- [ ] ${acceptance}

## Measurement plan
N/A — acceptance is checked directly.

## Rollout
N/A — no flag.

## Launch
N/A — no announcement.

## Risks
The first slice can ship independently.
`
