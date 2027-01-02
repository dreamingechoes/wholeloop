// The examples of the reference, the steps and the guides are what these commands print in an invented
// project (#715), so a page never shows an output that wl does not have. After a change of a text,
// npm run docs:examples writes them again.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'vitest'
import * as project from './examples-project.js'
import { atTheSameMoment, bind, expectKept, invented, linesOf } from './invented.js'

atTheSameMoment()

describe('the examples of the reference', () => {
  it('a change, from its question to its result', async () => {
    const f = invented()
    await f.wl('wl discover start date-formats "Which date formats do we use?"')
    await f.wl('wl discover check date-formats')
    f.doc('date-formats', 'brief.md', project.BRIEF)
    await f.wl('wl discover finish date-formats')
    await f.wl('wl frame start unreadable-dates "People do not understand our dates"')
    f.doc('unreadable-dates', 'problem.md', project.PROBLEM)
    await f.wl('wl frame decide unreadable-dates go --note "Support answers this every week"')
    await f.wl('wl done unreadable-dates --note "The team of invoices plans it"')
    writeFileSync(join(f.bin, 'exposure'), '0')
    await f.wl(`wl config bind flag.new-dates command "cat ${join(f.bin, 'exposure')}" --user`)
    const skill = join(f.root, '.claude/skills/release-notes')
    mkdirSync(skill, { recursive: true })
    writeFileSync(
      join(skill, 'SKILL.md'),
      '---\nname: release-notes\ndescription: Writes what a release changes for customers.\n---\n',
    )
    f.git('add', '-A')
    f.git('commit', '--quiet', '-m', 'docs: say how to write the release notes')
    f.git('push', '--quiet', 'origin', 'main')
    await f.wl('wl config bind comms.customers repository-skill release-notes --user')
    await f.wl('wl plan start clear-dates "Show dates as day, month and year"')
    f.doc('clear-dates', 'spec.md', project.SPEC)
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan approve clear-dates')
    await f.wl('wl next')
    await f.wl('wl build start clear-dates')
    const worktree = f.work('clear-dates')?.worktree ?? ''
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(resolve(f.root, worktree), name), text)
    await f.wl('wl prepare clear-dates comms.customers')
    await f.wl('wl check --for clear-dates')
    await f.wl('wl confirm clear-dates "An invoice is easy to read" --note "I read three"')
    await f.wl('wl build finish clear-dates')
    await f.wl('wl build commit clear-dates --message "feat(dates): name the month"')
    await f.wl('wl status clear-dates')
    await f.wl('wl status')
    await f.wl('wl pr clear-dates')
    await f.wl('wl pr clear-dates --status')
    const { branch, commit } = f.work('clear-dates') ?? {}
    f.git('merge', '--quiet', '--ff-only', branch ?? '')
    f.git('push', '--quiet', 'origin', 'main')
    const mergedAt = new Date().toISOString()
    f.pull({ state: 'MERGED', mergedAt, mergeCommit: { oid: commit } })
    await f.wl('wl release clear-dates')
    await f.wl('wl rollout clear-dates')
    await f.wl('wl learn clear-dates --metric questions-about-dates --value 1')
    await f.wl('wl learn clear-dates --no-wait')
    await f.wl('wl log clear-dates')
    await f.wl('wl open clear-dates')
    await f.wl('wl open clear-dates --print')
    await f.wl('wl view --no-open')
    await f.wl('wl view clear-dates --to clear-dates.html')
    await f.wl('wl view --verify clear-dates.html')
    await f.wl('wl open clear-dates --to clear-dates.md')
    // Each step to more people, as somebody does it: decide, change the flag and have it read.
    for (const percent of ['25', '100']) {
      await f.wl('wl rollout clear-dates --decision widen --note "Nobody wrote to support"')
      writeFileSync(join(f.bin, 'exposure'), percent)
      await f.wl('wl rollout clear-dates --applied')
    }
    await f.wl('wl learn clear-dates --decision keep --note "It did what we wanted"')
    await f.wl('wl clean clear-dates')
    await f.wl('wl lessons')
    await f.wl('wl plan start other-languages "Show dates in other languages"')
    await f.wl('wl drop other-languages "The new calendar solves it"')
    await f.wl('wl plan start short-names "Write short dates in a list"')
    // Nobody could say when this is done, so wl does not take it.
    f.doc('short-names', 'spec.md', project.SPEC.replace(/ — checked by the person/, ''))
    await f.wl('wl plan check short-names', 1)
  })

  it('a project that is prepared', async () => {
    const f = invented()
    await f.wl('wl install claude')
    const file = join(f.folder, 'home/.claude/settings.json')
    const settings = JSON.parse(readFileSync(file, 'utf8'))
    settings.permissions.allow = ['Bash(wl:*)']
    writeFileSync(file, JSON.stringify(settings))
    await f.wl('wl doctor')
    await f.wl('wl setup')
    await f.wl('wl setup --try')
    await f.wl('wl check')
    await f.wl('wl check --list')
    // The change of the example with a month that is not right, so that a check fails.
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(f.root, name), text.replace('month - 1', 'month - 2'))
    await f.wl('wl check --bail', 1)
    for (const name of Object.keys(project.BUILT))
      writeFileSync(join(f.root, name), project.FILES[name] ?? '')
    await f.wl('wl config set approvals spec')
    await f.wl('wl config bind metric.questions-about-dates person "the inbox of support"')
    await f.wl('wl config add-check syntax "node --check dates.js"')
    await f.wl('wl config show')
    await f.wl('wl flow')
    writeFileSync(join(f.root, 'AGENTS.md'), '# Rules\n\n- A date is never written by hand.\n')
    await f.wl('wl rules')
    await f.wl('wl guides')
    await f.wl('wl template spec --default')
    await f.wl('wl review angles')
    await f.wl('wl uninstall claude')
    await f.wl('wl tour --alone')
  })

  it('an initiative, and a branch that somebody wrote', async () => {
    const f = invented()
    await f.wl(
      'wl plan start readable-invoices --type initiative "Everybody understands an invoice"',
    )
    f.doc('readable-invoices', 'initiative.md', project.PRD)
    await f.wl('wl plan check readable-invoices')
    await f.wl('wl plan approve readable-invoices')
    await f.wl('wl status readable-invoices')
    await f.wl('wl plan publish readable-invoices')
    f.git('switch', '--quiet', '-c', 'short-dates')
    writeFileSync(join(f.root, 'dates.js'), project.BUILT['dates.js'] ?? '')
    f.git('commit', '--quiet', '-am', 'fix: name the month')
    await f.wl('wl pr start short-dates')
  })

  it('what wl finds by itself', async () => {
    const f = invented()
    f.write('updates.json', JSON.stringify(project.UPDATES))
    f.write('errors.json', JSON.stringify(project.ERRORS))
    await bind(f, 'maintenance.dependencies', `cat ${join(f.bin, 'updates.json')}`)
    await bind(f, 'signals.app-errors', `cat ${join(f.bin, 'errors.json')}`)
    await f.wl('wl config set signals.app-errors.when "people >= 10" --user')
    await f.wl('wl maintain')
    await f.wl('wl maintain show dependencies left-pad')
    await f.wl('wl maintain dismiss dependencies left-pad --reason "We remove it this month"')
    await f.wl('wl signals')
    await f.wl('wl signals --explain E-412')
    await f.wl('wl signals dismiss app-errors E-412 --reason "It comes from a test"')
    await bind(f, 'metric.search-time', 'echo 340')
    await bind(f, 'metric.search-errors', 'echo 0')
    await f.wl('wl goal start faster-search "A search answers in less than 200 ms"')
    f.doc('faster-search', 'goal.md', project.GOAL)
    await f.wl('wl goal check faster-search')
    await f.wl('wl goal approve faster-search')
    await f.wl('wl goal')
    await f.wl('wl learn start price-page --since 2026-12-01 "People find our prices"')
  })

  it('a repository in another folder', async () => {
    const f = invented()
    const old = join(f.folder, 'home/old/dates')
    mkdirSync(dirname(old), { recursive: true })
    f.git('clone', '--quiet', join(f.folder, 'origin.git'), old)
    await f.wl('wl plan start older-dates "Show the dates of older invoices"', 0, old)
    const now = join(f.folder, 'home/code/dates')
    mkdirSync(dirname(now), { recursive: true })
    renameSync(old, now)
    await f.wl('wl repo moved ~/old/dates', 0, now)
  })
})

it('has the output of every command of them', () =>
  expectKept('docs/reference/examples.json', linesOf('reference')))
