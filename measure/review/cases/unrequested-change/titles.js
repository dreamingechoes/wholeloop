// Normalises task titles shown in a list.
module.exports = function title(value) {
  return value.trim().replace(/ +/g, ' ').toLowerCase()
}
