// The most that one request may ask for. Each deployment can lower them in limits.json.
const LIMITS = { search: 200, export: 1000, imports: 50 }
module.exports = { ...LIMITS, ...require('../limits.json') }
