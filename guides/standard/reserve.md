# Checks that the builder does not see

Somebody will build this change from its spec. They run every check that they know, and a change can
pass all of them and still be wrong. Your checks look where a hurried change goes wrong. The builder
never sees them, and learns only the rule of one that failed.

## Find the rules

Read what was asked for before the plan. A plan can have left something out, and the builder works from
the plan. Then ask of each part of the task:

- **What did the example not say?** The task gives one case. Try another one that the same sentence
  covers: another value, two of them, none, one that is already right.
- **Where are the edges?** Empty, the first, the last, exactly the limit, one more than the limit.
- **What works today and is close to the change?** Somebody who corrects one path often breaks the one
  next to it.
- **What would pass the visible checks and still be wrong?** A result written by hand for the example.
  An error that is hidden and not handled.
- **What happens the second time?** Running it again, or using a result as the input.

Two or three rules that go to different places are worth more than ten about the same one.

## Write the rule

The builder reads this sentence when it fails, so it has to help without giving the answer.

- Say the behaviour in the words of the task: `A name with spaces around it is found.`
- Do not say a value that your check uses. `"  Ada " is found` lets a change pass for that value alone.
- Do not ask for more than the task does. A name of a function, a text of a message or a format that the
  task leaves open is a choice of the builder, and a check that needs it sends back a right change.
- One rule, one behaviour. With two in it, nobody knows which one failed.

## Write the check

- **Use what is there.** Look at how this repository runs its tests, and use the same tool in the same way.
  Install nothing, and do not use the network unless its tests do.
- **Go through a door that exists today**, such as a command, a public function or an address. What the
  change adds has a name only when the task or the spec gives it.
- **Say why in the output.** The person who looks at a failure reads what it printed.
- **End with the right code.** 0 passes, any other one fails. A script that goes on after an error ends
  well when it should not.
- **Leave nothing behind**, and need nothing that another check made. Use a temporary folder for what it
  writes.
- **Fast and the same every time.** No waiting, no date of today, no order that can change.

At least one has to fail on the code of today, because the change is not there yet. If all of them
pass, they do not look at the change. A check that passes today is still useful when it protects what
works, next to one that fails.

It has to fail for its rule. One that fails because a file is not found, or because of its own syntax, will
fail for ever.

## Examples

Each one uses what its repository already had. Yours can have something else.

A command line tool, with a shell script:

```sh
# Rule: A list without entries prints nothing and ends well.
set -eu
folder=$(mktemp -d)
: > "$folder/empty.txt"
out=$(./bin/report "$folder/empty.txt")
[ -z "$out" ] || { echo "expected nothing, and got: $out"; exit 1; }
```

A library in Python, with the module that comes with the language:

```python
# Rule: Two names that differ only in their capital letters are one person.
import unittest
from contacts import merge

class SameName(unittest.TestCase):
    def test_capitals(self):
        self.assertEqual(len(merge(["Ada Byron", "ada byron"])), 1)

unittest.main()
```

A library in Go, whose test has to be in its package. The command copies the file there first, and works
because each check has its own copy of the repository:

```sh
# Rule: A price is rounded once, after the discount.
set -eu
cp reserved/round_test.txt internal/price/reserved_round_test.go
go test ./internal/price -run TestReservedRound
```

A service in Ruby, with its own test command:

```sh
# Rule: Somebody without permission does not learn whether the invoice exists.
set -eu
cp reserved/hidden_invoice_test.rb test/integration/reserved_hidden_invoice_test.rb
bin/rails test test/integration/reserved_hidden_invoice_test.rb
```

## Before you answer

For each check, ask:

1. Which words of the task make this true? With no answer, leave it out.
2. Could somebody build the task well and fail this? Then it is too narrow.
3. Could somebody build it badly and pass all of these? Then a rule is missing.
