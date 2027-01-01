# Contribute to wholeloop

From a clone to a pull request. Every kind of help is welcome: a problem that you found, a page that was not
clear, a tool that you use and `wl` does not know.

Everybody here follows the [code of conduct](CODE_OF_CONDUCT.md).

## Prepare the repository

You need Node.js 22.13 or later, Git and npm. Nothing else has to be installed or signed in.

```sh
git clone https://github.com/dreamingechoes/wholeloop.git
cd wholeloop
npm ci
npm run build
node dist/wl.mjs --version
```

`npm ci` also adds a hook that runs the checks before each push. To see your version at work, run
`node dist/wl.mjs tour`: it makes one change in a project of its own, without a model and without your projects.

### Use one version while you change another

`npm link` leads to the files of your clone, so each build changes the `wl` that your projects use, also while one of
them works. To keep a version as it is, install it from its file, in a folder of its own:

```sh
npm run pack -- /tmp
npm install --global --prefix ~/wl-stable /tmp/wholeloop-0.1.0.tgz
WHOLELOOP_HOME=~/wl-stable/records ~/wl-stable/bin/wl --version
```

With `WHOLELOOP_HOME`, it has records of its own, and what you try in the clone does not touch them. `wl doctor` says
when the `wl` of your PATH comes from a clone.

## Choose something to do

- **A problem that you found, or something that is missing.** [Choose a
  form](https://github.com/dreamingechoes/wholeloop/issues/new/choose). It asks what we need to know, and everything
  that you write in it is public.
- **A security problem.** Do not open an issue. [The security policy](SECURITY.md) says how to tell us in private.
- **An issue that is open.** Say in it that you are on it. If it is not clear, ask there before you write code.
- **A tool or a client that is missing.** There is a guide for each one below.

For something large, open an issue first, so that nobody writes what will not fit.

## Make the change

1. Read [AGENTS.md](AGENTS.md). It is short, and it has the rules for people and for models.
2. Find the place in [the map of the code](docs/contributing/code.md). It says where each decision is made, and
   which tests prove it.
3. Make a branch, and change the code, its tests and its documentation together.

Some changes always have the same shape. Each one has a guide with its steps, its easy mistakes and the command
that proves it. They are skills too, so a coding client finds them when it opens the repository:

| Change | Guide |
| --- | --- |
| Another coding client | [maintain-add-client](.agents/skills/maintain-add-client/SKILL.md) |
| Another tracker, analytics service or tool | [maintain-add-source](.agents/skills/maintain-add-source/SKILL.md) |
| Another code host | [maintain-add-host](.agents/skills/maintain-add-host/SKILL.md) |
| A new setting | [maintain-add-setting](.agents/skills/maintain-add-setting/SKILL.md) |
| A new field, event or output | [maintain-change-records](.agents/skills/maintain-change-records/SKILL.md) |
| A look at the security of a change | [maintain-check-security](.agents/skills/maintain-check-security/SKILL.md) |

For a page, read [how the documentation is written](docs/contributing/documentation.md).

## Pass the gate

While you work, run the tests of what you touch:

```sh
npx vitest run test/pr
```

Before you push, run everything. It takes a few minutes:

```sh
npm run check
```

Only its last line counts: `CHECK PASS`, or `CHECK FAIL` with the step that failed. When the step is
`environment`, something on your computer keeps the tests from opening a local port or from reading processes, and
it says which.

### When it fails

A failure has one of three names. Say which one it is before you run anything again:

| Name | How you know | What you do |
| --- | --- | --- |
| **A defect** | It fails again with the same files | Correct it |
| **An unstable test** | It passes with the same files, and nothing outside failed | Do not hide it. Run its file many times, and open an issue with the message and how often it fails |
| **A failure of the service** | The job did not start, or lost its computer or its network before the last line of the gate | Run it again |

A check of a pull request is repeated only after a comment that says its name and links to the run that failed.
Without it, nobody can tell later whether the checks can be trusted.

## Open the pull request

1. Write each commit as `<type>(<scope>): <description>`, such as `fix(plan): keep the order of the criteria`. Its
   body says why, what you left out and how you tried it.
2. Push your branch, and open a pull request that names its issue.
3. Say what changes for whoever uses `wl`, how to try it and what you could not try. The text that GitHub puts there has
   a part for each one.

A person reads every pull request. If something has to change, the review says what and why.
