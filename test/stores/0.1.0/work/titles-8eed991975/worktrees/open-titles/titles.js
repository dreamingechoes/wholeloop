// Cleans the title of a task before it is saved.
module.exports = (value) => value.trim().replaceAll(/ +/g, ' ')
