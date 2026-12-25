---
about: Building with worked examples, for a model with room to read them
extends: standard
---

# Building in more depth

The rules above decide. What follows shows them at work, and how to find your way in a large codebase.

## Look around before you edit

1. Open the files that the spec names, and the test next to each one.
2. Search for the callers of what you will change. Read at least two.
3. Search for what the change needs by what it does, with two or three words: `slug`, `normalize`, `trim`. Look in the
   folders for shared code before you decide that it does not exist.
4. Look at the last change of the same kind in the history. It shows which files go together: the code, its test, a
   list where it is registered, a page of the documentation.
5. Write down the three to six steps of the change. Do them one at a time, each with its test.

## Reuse, with an example

The spec asks for the total of an invoice. `src/cart.js` already has:

```js
const total = (lines) => Math.round(lines.reduce((sum, line) => sum + line.price * line.units, 0) * 100) / 100
```

Copying that line into `src/invoice.js` works today. The next time somebody changes how it rounds, one of the two stays
behind. Move it to where both can import it, and change `cart.js` to use it. The tests of the cart prove that nothing
changed there.

Do not go further than that. If the cart also has a function that you would write in another way, leave it and tell
the person.

## Work that grows with the data

```js
// One request for each order: 500 orders, 500 requests.
for (const order of orders) order.customer = await customers.find(order.customerId)
```

```js
// One request for all of them, and a map to join them.
const found = await customers.findAll([...new Set(orders.map(({ customerId }) => customerId))])
const byId = new Map(found.map((customer) => [customer.id, customer]))
for (const order of orders) order.customer = byId.get(order.customerId)
```

The same happens with `includes` or `find` inside a loop, with a file that is read again, and with a regular
expression that is compiled each time. Ask how many items there will be in a year, not in the test.

## Errors, with an example

```js
// Hides the cause, and the caller believes that there are no rates.
try { return JSON.parse(text) } catch { return {} }
```

```js
try {
  return JSON.parse(text)
} catch (error) {
  throw new Error(`The rates in ${file} are not valid JSON. Correct the file, or delete it to download it again.`, { cause: error })
}
```

Check the input where it arrives, once. Code further in can then trust it. Follow what the project does: some return a
result, others throw.

## Tests, with an example

The spec says: "An amount without a currency, with an unknown one or below zero is refused."

```js
// Passes with an implementation that refuses nothing.
test('validates amounts', () => assert.ok(parse('10 EUR')))
```

```js
for (const [input, message] of [
  ['10', 'needs a currency'],
  ['10 ABC', 'ABC is not a currency'],
  ['-1 EUR', 'cannot be below zero'],
])
  test(`refuses ${input}`, () => assert.throws(() => parse(input), { message }))
```

- One case for each rule, with the message, so that one error does not hide another.
- Try the edges: none, one, the last that is allowed and the first that is not.
- See each test fail before the change, or undo the line that it protects for a moment. A test that you never saw fail can be
  testing nothing.

## When a check fails

1. Read the whole message, from the first error. The later ones are often its effect.
2. Say what you expected and what happened, in one sentence each.
3. Find the line that makes the difference. Change that, and nothing else.
4. If the second try fails for the same reason, your idea of the cause is wrong. Read the code again before the third.

Do not make the message disappear: no larger limit, no caught error, no looser comparison, no skipped test.

## Read your change as a reviewer

Before the checks, read the whole diff once:

- Is there a line that the spec does not need?
- Would somebody who knows this project notice that another person wrote it?
- What happens with nothing, with one and with ten thousand?
- What happens when the file, the network or the value is not there?
- Is something written twice?
- Does each test have the name in the spec?
