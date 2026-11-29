// Normalises task titles shown in a list.
module.exports = function title(value) {
  let result = value.trim()
  while (result.includes('  ')) result = result.replace('  ', ' ')
  return result
}
