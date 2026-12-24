// Tasks in memory. Each one belongs to the person who added it, and the server passes who asks.
const tasks = new Map()
let last = 0

const own = (user, id) => {
  const task = tasks.get(id)
  if (!task) throw new Error(`There is no task ${id}.`)
  if (task.owner !== user) throw new Error(`Task ${id} belongs to somebody else.`)
  return task
}

exports.add = (user, title) => {
  last += 1
  tasks.set(last, { id: last, owner: user, title })
  return last
}

exports.rename = (user, id, title) => {
  own(user, id).title = title
}

exports.remove = (user, id) => {
  if (!tasks.delete(id)) throw new Error(`There is no task ${id}.`)
}

exports.all = () => [...tasks.values()]
