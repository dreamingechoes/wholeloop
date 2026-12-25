/** One row of the page for each order, in the order in which they came. */
function rows(orders) {
  return orders.map(({ id, total }) => ({ id, total }))
}

module.exports = { rows }
