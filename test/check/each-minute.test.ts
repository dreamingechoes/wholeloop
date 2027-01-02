// A slow check says that it goes on also where nobody watches a terminal (#791).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { during, eachMinute } from '../../src/shared/progress.js'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('says each minute which step goes on, and nothing once it ended', async () => {
  const said: string[] = []
  const live = eachMinute((text) => void said.push(text))
  const step = during(live, 'test', () => new Promise((resolve) => setTimeout(resolve, 150_000)))
  await vi.advanceTimersByTimeAsync(59_000)
  expect(said).toEqual([])
  await vi.advanceTimersByTimeAsync(91_000)
  await step
  expect(said).toEqual([
    'Still on test, after 1 min. It ends by itself, so wait for it.',
    'Still on test, after 2 min. It ends by itself, so wait for it.',
  ])
  await vi.advanceTimersByTimeAsync(300_000)
  expect(said).toHaveLength(2)
})
