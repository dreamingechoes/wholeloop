const test = require('node:test')
const assert = require('node:assert')
const { exportOrders } = require('./export')

test('writes a line for each order', () => {
  assert.equal(
    exportOrders([{ id: 1, date: '2027-01-02', total: 30 }]),
    'id,date,total\n1,2027-01-02,30\n',
  )
})
