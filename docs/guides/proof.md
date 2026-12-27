# Send the proof of a change

Give somebody one page that says what was done and how it is proven, which they can check by themselves.

## Write it

Somebody who reviews a change, or who only wants to know what was done, does not have your records.
`wl view <slug> --to <file>` writes what they need in one page:

```text
$ wl view unique-products --to unique-products.html
Proof of unique-products, commit 3f2a91c: 4 criteria, 1 of them proven, 2 reviews, approved by a policy and not by a person.
  Left out: 2 paths of this machine, 1 address of the network.
Written: unique-products.html
```

![The proof of an invented change: what was asked, and how each of its four criteria is proven, held before, not compared or judged by a person](../images/proof.png)

It opens in any browser without `wl` and without a network, and it has seven parts:

1. **What was asked**, and what had to be true for it to be done.
2. **How each one is proven**: its check, and its result with and without the change. Only a criterion
   whose check fails without the change says *Proven*. One that held before, that was not tried without
   the change or that a person judged says that, with another sign.
3. **What you have to know**: a check that the change altered, a finding that somebody accepted, a new
   dependency, and what was decided with no person to ask.
4. **The review**: each angle, its score, what it needed, and whether another model read it.
5. **Who decided each step**: a person, the settings, or a policy, and then what that policy allowed.
6. **What happened after** its release, when its record says it.
7. **The commit, its files and its cost.**

What the record does not say is named, for example in a change of an earlier version.

**What stays out.** The paths of your machine, the names and addresses of people, the addresses of
your network and the values of secrets are taken out of every text, and the page says how many. What
the checks printed stays out too.

`--with output` puts the end of it in the page: `wl` shows it to you first and asks. In a script it
needs `--yes`. A name that is not in your Git settings cannot be recognized, so read the page before
you send it.

The file is never written over one that `wl` did not write, that has another change, or that somebody
edited. Run the command again to bring the proof of the same change up to date.

`--json` prints its data as `wholeloop/proof@1`, which is also inside the page. To have the proof of
everything that a policy finishes, choose a folder outside the project:

```sh
wl config set proof-folder ~/proofs --user
```

`wl run` and `wl factory` leave one file there for each change, and write it again when something else
happens to it. A folder that cannot be written is a note of the run, and stops nothing.

## Checking a proof that you received

A page is worth what you can check of it. With the file and a clone of the repository, without any
record of `wl`:

```text
$ wl view --verify unique-products.html
unique-products, checked on 2027-01-12.
  ✓ Commit 3f2a91c has exactly the files that were checked.
  ✓ Those files are in main, in 9d0c7e4.
  This says which files were checked. It does not say who wrote the page.
To run its checks again on that commit: wl view --verify unique-products.html --again
```

| What it finds | What it says |
| --- | --- |
| The commit is here and has the same files | They are the ones that were checked |
| The default branch has the same change with other files around it | The change is the same, and the rest moved. It names the commits that came before |
| The merge has something else in the files of the change | It is not what was checked, and which files are different |
| The commit is not in this clone | It cannot be known here, and how to bring it |
| Somebody changed the page after `wl` wrote it | The page is refused |

It finds a squash, a rebase and a merge commit, because Git gives the same id to the same content. It
ends with 0 when the page speaks of these files, with 1 when it does not, and with 3 when it cannot be
known here or the page is refused, so a script can use it. `--json` prints `wholeloop/proof-check@1`.

`--again` runs the checks that the repository itself declares at that commit, in a copy that is removed
afterwards. It shows them first and asks, and a script needs `--yes`. **No command of the page ever
runs**, so a criterion whose command is not one of those checks says that it cannot be repeated here.

What it does not prove:

- **Who wrote the page.** It has no signature. Somebody who writes a whole page again can say anything in
  it, except files that the commit does not have, and a result that `--again` does not repeat. Who wants a
  signature can sign the file with what they already use.
- **That a check failed without the change.** `--again` repeats only what was seen with the change.
- **What the review said and who decided.** The page says it, and Git does not know it.
- **The text of a page from another version of `wl`.** That version can draw it in another way, and
  `--verify` says that it could not compare them.

<!-- navigation: npm run docs writes it -->

---

[← Work towards a goal](goals.md) · [All the pages](../README.md) · [Follow a launch →](launch.md)
