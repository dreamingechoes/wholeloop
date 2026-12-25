/** Takes a book off the shelf. */
module.exports = function remove(shelf, title) {
  const at = shelf.findIndex((book) => book.title === title)
  if (at < 0) return { ok: false, reason: `${title} is not on the shelf.` }
  const [book] = shelf.splice(at, 1)
  return { ok: true, book }
}
