// A checkpoint is a calendar offset agreed in the plan or the repository default.
export function checkpointDays(text: string): number[] | null {
  if (text.trim().toLowerCase() === 'none') return []
  const days = text.split(',').map((part) => {
    const day = /^D\+(\d+)$/i.exec(part.trim())?.[1]
    return day === undefined ? NaN : Number(day)
  })
  return days.every((day, index) => Number.isSafeInteger(day) && day > (days[index - 1] ?? -1))
    ? days
    : null
}
