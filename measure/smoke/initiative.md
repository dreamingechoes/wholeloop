# Improve task titles

## Problem
Repeated spaces and unlabelled titles make the fixture output hard to read.

## Hypothesis
Normalising spaces and adding a label makes task titles easier to recognise.

## Who it is for
Readers of the fixture task list.

## Goal
Task titles have consistent spacing and a recognisable label.

## Acceptance
1. Repeated spaces collapse while tabs stay unchanged.
2. A labelled title starts with Task when labels are enabled.

## Measurement plan
Checkpoints: D+0

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| title-errors | guardrail | 10 (measured 2026-12-01 · fixture) | at most baseline +5% | metric.title-errors | current | close at the end of the fixture run |
| bounce | guardrail | 90% (declared 2026-12-01 · fixture report) | at most baseline (+0%) | person: fixture report | current | close at the end of the fixture run |

## Rollout
Flag: flag.title-label

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 0% | always | the person confirms the titles are legible | the person sees a broken title layout |
| 100% | metric "title-errors" at most +5% over baseline | always | none |

## Launch
N/A — the fixture has no external audience.

## Risks
The label is only visible when the flag is enabled.

## Out of scope
Other text in the task list stays the same.

## Slices
- [ ] tidy-title-spaces (fix): Collapse repeated spaces while leaving tabs unchanged.
  Covers: acceptance 1
- [ ] add-title-label (feat): Add an optional Task label through title-label.js.
  Covers: acceptance 2; instruments title-errors; adds flag title-label
