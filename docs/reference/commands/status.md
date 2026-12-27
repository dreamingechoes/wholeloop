# wl status

Show where each piece of work is.

## wl status

List the open work of this repository, what needs you first.

```text
wl status [--all] [--json]
```

| Option | What it does |
| --- | --- |
| `--all` | The work of every repository, and not only of this one. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/status@2`.

```text
$ wl status
clear-dates       committed  commit 9f2c41b, ready for a pull request: wl pr clear-dates; 1 checked
                             by the person (for 14m)
unreadable-dates  done       ended with its decision to go ahead: The team of invoices plans it (for
                             1h 38m)
date-formats      answered   1 finding, 1 unknown, budget 30.0k, spend not readable (for 1h 59m)
```

## wl status <slug>

Show one piece of work: its attempts, its checks, its reviews and what is next.

```text
wl status <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/status@2`.

```text
$ wl status clear-dates
clear-dates  committed  commit 9f2c41b, ready for a pull request: wl pr clear-dates; 1 checked by
                        the person (for 7m)
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl next](next.md) · [All the pages](../../README.md) · [wl view →](view.md)
