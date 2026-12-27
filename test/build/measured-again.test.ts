// What was slow beside many others is measured again. It only waits to run alone when that can change
// the answer (#720).
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fileBudget } from '../../scripts/test-budget.mjs'

const report = (files: Record<string, number>) => ({
  testResults: Object.entries(files).map(([name, seconds]) => ({
    name: join('/repo', name),
    startTime: 0,
    endTime: seconds * 1000,
  })),
})
const SLOW = { 'a.test.ts': 30, 'b.test.ts': 25, 'c.test.ts': 21, 'd.test.ts': 2 }

async function budget(...answers: (Record<string, number> | undefined)[]) {
  const asked: string[] = []
  const result = await fileBudget(
    report(SLOW),
    '/repo',
    true,
    async (names: string[], workers: number) => {
      asked.push(`${workers}: ${names.join(' ')}`)
      const answer = answers.shift()
      return answer && report(answer)
    },
  )
  return { ...result, asked }
}

it('believes a file that fits with others beside it, and runs alone only the rest', async () => {
  const { passed, asked, lines } = await budget(
    { 'a.test.ts': 8, 'b.test.ts': 22, 'c.test.ts': 9 },
    { 'b.test.ts': 19 },
  )
  expect(asked).toEqual(['3: a.test.ts b.test.ts c.test.ts', '1: b.test.ts'])
  expect(passed).toBe(true)
  expect(lines.slice(0, 3)).toEqual([
    'Test file a.test.ts took 30.000s, and 8.000s with little beside it. The computer was busy.',
    'Test file b.test.ts took 25.000s, and 19.000s alone. The computer was busy.',
    'Test file c.test.ts took 21.000s, and 9.000s with little beside it. The computer was busy.',
  ])
})

it('fails for a file that is slow also when it runs alone', async () => {
  const { passed, lines } = await budget(
    { 'a.test.ts': 8, 'b.test.ts': 22, 'c.test.ts': 9 },
    { 'b.test.ts': 21 },
  )
  expect(passed).toBe(false)
  expect(lines[1]).toContain('21.000s alone, over 20s.')
})

it('believes nothing of a measurement that failed', async () => {
  const { passed, asked } = await budget(undefined, undefined)
  expect(asked).toEqual(['3: a.test.ts b.test.ts c.test.ts', '1: a.test.ts b.test.ts c.test.ts'])
  expect(passed).toBe(false)
})
