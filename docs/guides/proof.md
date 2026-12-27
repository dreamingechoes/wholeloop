<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Send the proof of a change**

# Send the proof of a change

You will have one page that says what was done and how it is proven, which somebody without your records can check.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Write the page](#write-the-page)
- [Check a page that you received](#check-a-page-that-you-received)
- [Write one for each change](#write-one-for-each-change)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

The change needs a commit that `wl` made. Nobody needs `wl` or a network to read the page.

## Write the page

```text
$ wl view clear-dates --to clear-dates.html
Proof of clear-dates, commit 9f2c41b: 2 criteria, 1 of them proven, 0 reviews, approved by a person.
  Left out: what 1 check printed.
  …
Written: clear-dates.html
```

![The proof of an invented change: what was asked, and how each of its four criteria is proven, held before, not compared or judged by a person](../images/proof.png)

It says what was asked, how each criterion is proven, what you have to know, who reviewed and decided, and the commit with
its files. *Proven* is only for a criterion whose check fails without the change. One that held before, or that a person
judged, says that instead.

**What stays out.** Paths of your machine, names and addresses of people, addresses of your network, the values of secrets
and what the checks printed. The page says how many. `wl` recognizes a name only when it is in your Git settings, so read the
page before you send it. `--with output` adds the end of what the checks printed, after it shows it to you.

## Check a page that you received

With the file and a clone of the repository:

```text
$ wl view --verify clear-dates.html
clear-dates, checked on 2026-12-07.
  ✓ Commit 9f2c41b has exactly the files that were checked.
  ✓ Those files are in main, in 9f2c41b.
  This says which files were checked. It does not say who wrote the page.
To run its checks again on that commit: wl view --verify clear-dates.html --again
```

It ends with 0 when the page speaks of these files, with 1 when it does not and with 3 when it cannot know. A squash or a
rebase is recognized, because Git gives the same id to the same content.

`--again` runs the checks that the repository declares at that commit, in a copy. It never runs a command of the page.

It does not prove who wrote the page, that a check failed without the change, or what the review said. Whoever wants a
signature can sign the file.

## Write one for each change

```sh
wl config set proof-folder ~/proofs --user
```

`wl run` and `wl factory` then leave the page of each change in that folder, and keep it up to date.

## What can go wrong

| Message | What to do |
| --- | --- |
| `… has nothing committed, so there is nothing to prove.` | Finish the build first |
| `… was changed after wl wrote it, so its text and its data do not say the same.` | Ask whoever sent it for the page as it was |
| `… is not the proof of a change.` | It is another file. Write one with `wl view <slug> --to <file>` |
| `Commit … is not in this clone, so its checks cannot run again.` | Fetch that branch, and verify it again |

## Next

- [Follow the work](follow-the-work.md), for your own pages

<!-- navigation: npm run docs writes it -->

---

[← Work towards a goal](goals.md) · [All the pages](../pages.md) · [Follow a launch →](launch.md)
