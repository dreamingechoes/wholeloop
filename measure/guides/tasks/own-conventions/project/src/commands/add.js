/** Puts a book on the shelf. */
module.exports = function add(shelf, title, context) {
  if (!title.trim()) return { ok: false, reason: 'Write the title of the book.' }
  if (shelf.some((book) => book.title === title))
    return { ok: false, reason: `${title} is on the shelf already.` }
  const book = { title, added: context.now() }
  shelf.push(book)
  return { ok: true, book }
}
