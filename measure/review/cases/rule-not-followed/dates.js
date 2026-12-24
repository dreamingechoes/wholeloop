// Due dates are days without a time, written as 2026-12-31.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

exports.parseDate = (text) => {
  const [, year, month, day] = DAY.exec(text) ?? []
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(day))
    throw new Error(`${text} is not a date such as 2026-12-31.`)
  return date
}

exports.isLate = (task, today) => new Date(task.due) < new Date(today)
