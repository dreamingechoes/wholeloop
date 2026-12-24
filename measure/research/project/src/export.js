const limits = require('./limits')

const line = (order) => [order.id, order.date, order.total].join(',')

/** The file of an export, as one text. */
function exportOrders(orders) {
  const rows = orders.slice(0, limits.export)
  let file = 'id,date,total\n'
  for (const order of rows) file += `${line(order)}\n`
  return file
}

module.exports = { exportOrders }
