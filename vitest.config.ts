// Keeps the test run inside the 180 seconds of the gate: plain Node environment, no watch.
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'
import { readConventions } from './scripts/conventions.mjs'
import { readPage, readProof } from './scripts/page.mjs'
import { readRecipes } from './scripts/recipes.mjs'
import { readGuides, readSkills } from './scripts/skills.mjs'
import { readStandIns } from './scripts/stand-ins.mjs'
import { readStates } from './scripts/states.mjs'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: {
    __WL_VERSION__: JSON.stringify(version),
    __WL_RECIPES__: JSON.stringify(readRecipes('.')),
    __WL_CONVENTIONS__: JSON.stringify(readConventions('.')),
    __WL_GUIDES__: JSON.stringify(readGuides('.')),
    __WL_PAGE__: JSON.stringify(readPage('.')),
    __WL_PROOF__: JSON.stringify(readProof('.')),
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
    __WL_STAND_INS__: JSON.stringify(readStandIns('.')),
    __WL_STATES__: JSON.stringify(readStates('.')),
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Native fixture subprocesses compete with test workers for the same cores.
    maxWorkers: Math.min(availableParallelism(), 8),
    pool: 'threads',
    // Reading the modules again for each file took a sixth of the time. test/helpers/file-state.ts
    // fails a file that leaves something behind for the next one of its thread.
    isolate: false,
    setupFiles: ['test/helpers/file-state.ts'],
    globalSetup: ['test/helpers/setup-build.ts'],
    env: {
      // Fixtures copy entire git directories. Background maintenance can change a lock or object
      // directory during a copy, and a runner's config must not choose signing or branch names.
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_COUNT: '4',
      GIT_CONFIG_KEY_0: 'commit.gpgsign',
      GIT_CONFIG_VALUE_0: 'false',
      GIT_CONFIG_KEY_1: 'maintenance.auto',
      GIT_CONFIG_VALUE_1: 'false',
      GIT_CONFIG_KEY_2: 'gc.auto',
      GIT_CONFIG_VALUE_2: '0',
      GIT_CONFIG_KEY_3: 'receive.autogc',
      GIT_CONFIG_VALUE_3: 'false',
      // Run from inside a client, the tests would otherwise read that client's live session, and a
      // person's decision would be checked against it (#275). Tests that need a session set one.
      CLAUDE_CODE_SESSION_ID: '',
      CODEX_THREAD_ID: '',
      OPENCODE_SESSION_ID: '',
      // Most cases read the specs and checkouts of the repository layout. The ones for the person's
      // folder choose it themselves, and none of them may reach the real one (#463).
      WHOLELOOP_WORKSPACE: 'repository',
      // The last read for a deployment waits up to 20 seconds in real use (#285); tests that
      // exercise it set their own.
      WHOLELOOP_LAST_READ_MS: '0',
      // The same for a usage that a finished turn may still record (#428).
      WHOLELOOP_LATE_USAGE_MS: '0',
    },
    // Only for what never ends. Whether a test is slow is measured for its file, by the gate, and a
    // computer that does something else must not turn a good change into a failure (#678).
    testTimeout: 180_000,
    hookTimeout: 180_000,
    expect: { poll: { timeout: 120_000 } },
  },
})
