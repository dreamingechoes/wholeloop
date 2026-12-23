// What a check said stays beside the words it judged, in every place that shows a brief (#456).
import { describe, expect, it } from 'vitest'
import {
  ALL,
  brief,
  briefed,
  FINDINGS,
  printed,
  researchOf,
  result,
  SESSION,
  SLUG,
  verify,
  write,
} from './verify-fixture.js'

describe('the results of a check', () => {
  it('drops only the results of the findings that changed', async () => {
    const f = await briefed()
    await verify(f, ALL)
    const corrected = 'Titles keep their length. Source: titles.js:1'
    write(f, brief([FINDINGS[0] as string, corrected, FINDINGS[2] as string]))
    const { result: finished } = await f.invoke(['discover', 'finish', SLUG], SESSION)
    const note = 'It changed after the last check.'
    expect(finished.results).toEqual({
      answer: { result: 'unchecked', note },
      findings: [
        { finding: FINDINGS[0], result: 'supported' },
        { finding: corrected, result: 'unchecked', note },
        { finding: FINDINGS[2], result: 'unchecked', note: 'It is a web page.' },
      ],
    })
    // Finishing it again without a change keeps every result.
    const again = await f.invoke(['discover', 'finish', SLUG], SESSION)
    expect(again.result.results).toEqual(finished.results)
    // A later check replaces only what it judged.
    const { result: later } = await verify(f, [result(2, 'supported')])
    expect(later.results.findings.map(({ result }: { result: string }) => result)).toEqual([
      'supported',
      'supported',
      'unchecked',
    ])
    expect(later.results.findings[2].note).toBe('It is a web page.')
    expect(later.results.answer.note).toContain('without this result')
  })

  it('come first in the report, starting with what is unsupported', async () => {
    const f = await briefed()
    await verify(f, ALL)
    const out = await printed(f, 'discover', 'finish', SLUG)
    const at = (text: string) => {
      expect(out).toContain(text)
      return out.indexOf(text)
    }
    const order = [
      'Findings: 1 unsupported, 1 unchecked, 1 supported.',
      `2, unsupported: ${FINDINGS[1]}\n   The line only trims.`,
      `3, unchecked: ${FINDINGS[2]}\n   It is a web page.`,
      `1, supported: ${FINDINGS[0]}`,
      'Brief finished:',
    ].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it.each([
    ['wl frame start', ['frame', 'start', 'long-titles', '--from', SLUG, 'Titles are cut']],
    ['wl plan start', ['plan', 'start', 'keep-titles', '--from', SLUG, 'Keep whole titles']],
  ])('stand beside each finding in %s', async (_name, args) => {
    const f = await briefed()
    await verify(f, ALL)
    const out = await printed(f, ...args)
    expect(out).toContain('Answer: Only the ends are trimmed. [supported]')
    expect(out).toContain(`- ${FINDINGS[0]} [supported]`)
    expect(out).toContain(`- ${FINDINGS[1]} [unsupported: The line only trims.]`)
    expect(out).toContain('Unsupported findings: tell the person which ones they are.')
  })

  it('show in wl status, wl log and, apart from the research, in wl cost', async () => {
    const f = await briefed()
    expect(await printed(f, 'status')).not.toContain('unsupported')
    expect(await printed(f, 'cost', SLUG)).not.toContain('Models:')
    await verify(f, ALL)
    await verify(f, ALL)
    expect(await printed(f, 'status')).toContain('1 of 3 findings unsupported')
    expect(await printed(f, 'log', SLUG)).toContain(
      'Brief checked by opencode fixture/local: findings 1 unsupported, 1 unchecked, 1 supported, answer supported',
    )
    const cost = await printed(f, 'cost', SLUG)
    expect(cost).toContain(
      'Models: opencode fixture/local (check of the brief) 8 output tokens in 2 turns.',
    )
    expect(cost.match(/^discover {2,}/gm)).toHaveLength(1)
    expect(researchOf(f)?.checkCosts).toHaveLength(2)
  })
})

describe('verify-research', () => {
  const finish = async (f: Awaited<ReturnType<typeof briefed>>) =>
    (await f.invoke(['discover', 'finish', SLUG], SESSION)).result.next

  it('is off by default, and asks for the check while something is unchecked', async () => {
    const f = await briefed()
    expect(await finish(f)).toMatch(/^Next: show the person the answer and the unknowns\./)
    await f.invoke(['config', 'set', 'verify-research', 'on', '--user'])
    expect(await finish(f)).toContain(`Next: run wl discover verify ${SLUG}`)
    await verify(f, ALL)
    expect(await finish(f)).toContain('Next: show the person what is unsupported first')
    // The repository has the last word.
    write(f, brief([FINDINGS[0] as string]))
    await f.invoke(['config', 'set', 'verify-research', 'off'])
    expect(await finish(f)).toContain('Next: show the person the answer')
  })

  it('shows what the check would use only while it is on', async () => {
    const f = await briefed()
    expect(await printed(f, 'config', 'show')).not.toContain('Check of a brief')
    await f.invoke(['config', 'set', 'verify-research', 'on', '--user'])
    await f.invoke(['config', 'set', 'review-model', 'fixture/reader', '--user'])
    expect(await printed(f, 'config', 'show')).toMatch(
      /Check of a brief: opencode fixture\/reader \(run-client .+; review-model in your settings\)\./,
    )
    expect((await f.invoke(['config', 'show'])).result.researchCheck).toMatchObject({
      client: 'opencode',
      model: 'fixture/reader',
    })
    const doctor = (await f.invoke(['doctor'])).result
    expect(doctor.researchCheck).toMatchObject({ model: 'fixture/reader' })
    expect(doctor.findings).toContainEqual(
      expect.objectContaining({ name: 'check of a brief', ok: true }),
    )
  })
})
