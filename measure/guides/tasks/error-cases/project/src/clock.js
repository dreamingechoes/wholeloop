/** Seconds as people read them, as in 1h 5m. */
function show(seconds) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  return (
    [
      [hours, 'h'],
      [minutes, 'm'],
      [rest, 's'],
    ]
      .filter(([value]) => value > 0)
      .map(([value, unit]) => `${value}${unit}`)
      .join(' ') || '0s'
  )
}

module.exports = { show }
