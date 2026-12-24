// Orders tasks for the list. It never changes the list that it receives.
const byTitle = (tasks) => [...tasks].sort((a, b) => a.title.localeCompare(b.title))

module.exports = { byTitle }
