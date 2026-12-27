// What a turn is told when nobody will answer it.
import { DECIDED_ALONE } from '../plan/tracker-questions.js'

/** How a plan settles a question with nobody there. The next review reads the choice (#559). */
export const SETTLE = `Take the answer that loses nothing and is the easiest to undo, and write it under Assumptions as "${DECIDED_ALONE}". Leave Open questions empty.`
