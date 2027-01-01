<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **JSON contracts**

# JSON contracts

What a script can read from wl, and how it changes between versions.

The schemas and the events are *provisional*: [what can change](stability.md) says what that means.

## Schemas and versions

Commands with `--json` print one object, identified by its `schema` field, such as
`wholeloop/status@2` or `wholeloop/error@1`. The package ships the matching JSON Schemas
under [`schemas/`](../../schemas/), one file per versioned name. A schema describes every field
that version can emit, including which ones may be absent.

Adding an optional field keeps the version. Removing or renaming a field, or changing its
type or meaning, requires the next version. A command may offer both versions for one
release when a consumer needs time to switch. Readers can ignore optional fields introduced
after the schema copy they use.

A review minimum supplied by `flow` keeps `from: "user"` and adds `flow: true`.
A setting supplied by the same default keeps `source: "default"` and adds `flow: true`.
Earlier records omit the field. The closed list of question names in `setup@1` requires
`setup@2` for the new question.

The starting events for a question and a plan can carry `flow` (`light` or `full`).
Its absence leaves older runs on their original settings lookup. A named preview adds
`slug` to `wholeloop/flow@1`.

New events use `wholeloop/event@2`, which adds the `kept` sensitivity result. Existing
`wholeloop/event@1` lines remain readable against their original schema. If a line fails validation, it is skipped during
projection. `wl status` and `wl doctor` report the run and line, also under `invalidEvents`
in JSON. An incomplete final line from an interrupted append is tolerated.

Run `npm run schemas` after changing a contract. The gate checks the published files against
their declarations and compares them with committed versions.

<!-- navigation: npm run docs writes it -->

---

[← What can change](stability.md) · [All the pages](../pages.md) · [Interface reference →](interfaces.md)
