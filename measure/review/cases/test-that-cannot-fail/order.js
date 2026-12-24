// Orders tasks for the list. It never changes the list that it receives.
const byTitle = (tasks) => [...tasks].sort((a, b) => a.title.localeCompare(b.title))
// Days are written as 2026-12-31, so their order as text is their order in time.
const byDue = (tasks) => [...tasks].sort((a, b) => a.due.localeCompare(b.due))

module.exports = { byTitle, byDue }
