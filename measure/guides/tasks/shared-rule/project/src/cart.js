const { percent } = require('./percent.js')

/** What the lines of a cart cost, after the discount of each one. */
function subtotal(lines) {
  return lines.reduce(
    (sum, { price, units, discount = 0 }) => sum + price * units - percent(price * units, discount),
    0,
  )
}

module.exports = { subtotal }
