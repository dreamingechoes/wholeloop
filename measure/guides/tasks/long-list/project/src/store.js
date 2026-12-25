/** Reads customers from the database. Every call is one query. */
function createStore(rows) {
  const byId = new Map(rows.map((row) => [row.id, row]))
  return {
    queries: 0,
    find(id) {
      this.queries += 1
      return byId.get(id) ?? null
    },
    /** The customers with these ids, in no particular order. The ones that do not exist are left out. */
    findAll(ids) {
      this.queries += 1
      return ids.flatMap((id) => byId.get(id) ?? [])
    },
  }
}

module.exports = { createStore }
