<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Contributing](../pages.md#contributing) › **Publish a version**

# Publish a version

How the maintainer publishes a version on npm, and what to do when a step fails.

The number of a version is used for ever once it is on npm. So everything that can be wrong is looked for before, and the last
step is the only one that nobody can take back.

<!-- contents: npm run docs writes them -->
## Table of contents

- [What happens with a tag](#what-happens-with-a-tag)
- [Only once](#only-once)
- [Each version](#each-version)
- [When a candidate becomes a version](#when-a-candidate-becomes-a-version)
- [When something fails](#when-something-fails)
- [What it does not do](#what-it-does-not-do)
<!-- end of the contents -->

## What happens with a tag

1. **It is allowed or not.** The tag is `vX.Y.Z`, its commit is in `main`, the seven checks of that commit are green, and the package,
   its lock file and the changelog have the same number and a date.
2. **The file is made**, and its checksum goes to every other job.
3. **It is made again on macOS and on Linux.** A file with another checksum stops everything. Each one is installed in a clean
   place and used.
4. **A draft of the release** has the file, its notes and its checksum. Only the maintainers see it.
5. **npm gets the file**, with a proof of the commit and the workflow that made it. There is no token: npm trusts this workflow.
6. **It is installed from npm** on both systems and compared with the one that was tried.
7. **The release is shown** to everybody.

[publish.yml](../../.github/workflows/publish.yml) has the jobs, and [release.mjs](../../scripts/release.mjs) decides.

## Only once

npm can only trust a workflow for a package that exists. So the first thing that it gets is a candidate that the maintainer sends by
hand, and the first version already comes from the workflow. These steps need the account of the maintainer:

1. Turn on two-factor authentication in the account of npm.
2. Prepare the candidate `0.1.0-next.1` as [each version](#each-version), up to its rehearsal, and do not write its tag.
3. On its commit in `main`, make the file and compare its checksum with the one of the rehearsal:

   ```sh
   npm ci && npm run build
   node scripts/release.mjs pack .
   npm publish ./wholeloop-0.1.0-next.1.tgz --access public --tag next
   ```

4. Trust the workflow, with npm 11.15 or later:

   ```sh
   npm trust github wholeloop --file publish.yml --repo dreamingechoes/wholeloop --allow-publish
   ```

5. In the settings of the package, under *Publishing access*, choose the option that asks for two factors and disallows tokens.
6. Go on with 0.1.0 soon. npm forgets a workflow that publishes nothing in two days.

## Each version

1. Write what changes in [CHANGELOG.md](../../CHANGELOG.md), under its number. What breaks goes first, with what to do about it.
2. Change the number with `npm version <number> --no-git-tag-version`, which writes the package and its lock file.
3. Keep the records of this version with `npm run build && npm run keep-store`. Only the files that are not as in the version
   before go to `test/stores/<number>`, and when it writes the same there is nothing to keep. Every later version has to go on
   with them. Nobody changes them once the version is published. A candidate does not need them.
4. On the day, write the date in the changelog. A candidate, as in `0.2.0-next.1`, does not need one.
5. Open a pull request with all of it, and merge it.
6. Wait until the checks of that commit in `main` are green.
7. Rehearse it: start **Publish** by hand, or run `gh workflow run publish.yml`. It does the first three steps and says what it would publish.
   With something missing it goes on too, so one rehearsal names everything, and it ends in red.
8. Write the tag on that commit and send it:

   ```sh
   git tag -s v0.2.0 -m "0.2.0"
   git push origin v0.2.0
   ```

9. When it ends, look at the page of the package on npm and at the release.

A candidate goes to the channel `next`, so only who writes `wholeloop@next` gets it. Everything else goes to `latest`.

## When a candidate becomes a version

A candidate was used for days, and the version is another file with another number. So both are compared, letter by letter:

```sh
npm pack wholeloop@1.0.0-next.3
npm pack wholeloop@1.0.0
npm run same-package -- wholeloop-1.0.0-next.3.tgz wholeloop-1.0.0.tgz
```

It ends with `SAME PASS` only when the differences are the ones of [may-differ.json](../../scripts/may-differ.json): the number of the
version, and the two pages that `wl` never reads. A skill, a guide or a recipe can never be on that list, because a word there changes what
a model does. The list is accepted before the candidate begins its days.

Do it twice. Before the tag, build the commit of the version with the number of the candidate and compare it with the candidate, so that
even the numbers are equal. After npm has the version, compare the two files that anybody can download, and put what it prints in the
release. Any other difference is another candidate.

## When something fails

| Where | What is outside | What you do |
| --- | --- | --- |
| Before the draft | Nothing | Correct the cause. If the commit is right, run the failed jobs again |
| After the draft, before npm | A draft that nobody else sees | Run the failed jobs again with the same tag. To correct the code, delete the draft and the tag first |
| npm said no | The draft | Read its reason. The number is still free when `npm view wholeloop@0.2.0` finds nothing |
| After npm | The version | Do not delete it. Mark it, and correct it with the next number |

To mark a version that went wrong:

```sh
npm deprecate wholeloop@0.2.0 "It does not start on Linux. Install 0.2.1."
npm dist-tag add wholeloop@0.1.0 latest
```

The second line gives the earlier version to who installs it meanwhile. Leave the release as a draft, and say in the changelog of the next
version what was wrong.

## What it does not do

- **It does not choose the number.** Whether something breaks for a person is a judgement.
- **It does not publish each merge.** A version is a promise, and somebody has to decide it.
- **It does not take a version back.** Who installed it keeps it, and its number is lost anyway.

<!-- navigation: npm run docs writes it -->

---

[← Write documentation](documentation.md) · [All the pages](../pages.md)
