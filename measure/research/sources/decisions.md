## Limit of the orders export (2025-03-04)
The limit goes down to 500 orders. The server builds the whole file in memory, and two exports of 5,000 orders at the same time stopped it. Owner: platform.

## Raise the orders export to 2,000 (2026-02-10)
Accepted. The new server has more memory, so the limit goes up to 2,000 orders in March.

## Orders export, review of February (2026-05-19)
The increase to 2,000 is withdrawn. The load test stopped the server again at 1,400 orders. The limit stays until the file is sent in parts, which nobody has started.

## Limit of the search (2025-06-12)
The search shows 200 results. More of them made the page slow on phones.

## Format of the exports (2025-09-30)
Exports stay as CSV. A spreadsheet format was rejected, because it needs a library that nobody maintains.

## Limit of the imports (2026-03-22)
An import takes 50 files, which is what one request can carry.
