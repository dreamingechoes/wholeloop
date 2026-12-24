const { exportOrders } = require('./export')

/** GET /orders/export. The orders come sorted by date, with the oldest one first. */
function exportRoute(request, response, store) {
  const orders = store.ordersBetween(request.query.from, request.query.to)
  response.setHeader('content-type', 'text/csv')
  response.setHeader('content-disposition', 'attachment; filename="orders.csv"')
  response.end(exportOrders(orders))
}

module.exports = { exportRoute }
