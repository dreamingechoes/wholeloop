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
    testTimeout: 15000,
  },
})
