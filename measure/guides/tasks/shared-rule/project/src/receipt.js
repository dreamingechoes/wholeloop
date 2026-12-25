const { subtotal } = require('./cart.js')

const euros = (cents) => `${(cents / 100).toFixed(2)} EUR`

/** The lines that the till prints. */
function receipt(lines) {
  return [
    ...lines.map(({ name, price, units }) => `${units} x ${name} ${euros(price)}`),
    `Total ${euros(subtotal(lines))}`,
  ]
}

module.exports = { receipt }
