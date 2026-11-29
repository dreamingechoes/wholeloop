// Keeps the test run inside the one-minute gate: plain Node environment, no watch.
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { readSkills } from './scripts/skills.mjs'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: {
    __WL_VERSION__: JSON.stringify(version),
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/helpers/setup-build.ts'],
    // Temporary repositories must not depend on the developer's commit signing setup.
    env: { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' },
    testTimeout: 15000,
  },
})
