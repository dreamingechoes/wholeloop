/** A percentage of some cents, in whole cents. A half goes to the even cent, as the accounts do. */
function percent(cents, rate) {
  const exact = (cents * rate) / 100
  const down = Math.floor(exact)
  const rest = exact - down
  if (rest < 0.5) return down
  if (rest > 0.5) return down + 1
  return down % 2 === 0 ? down : down + 1
}

module.exports = { percent }
