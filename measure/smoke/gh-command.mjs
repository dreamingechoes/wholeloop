// Answers one call of the fixture host as a command of its own, for the runs that share no process.
import { answer } from './gh.mjs'

const { out, err, code } = await answer({
  args: process.argv.slice(2),
  env: process.env,
  cwd: process.cwd(),
})
process.stdout.write(out)
process.stderr.write(err)
process.exitCode = code
