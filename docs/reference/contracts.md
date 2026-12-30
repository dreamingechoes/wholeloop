<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **JSON contracts**

# JSON contracts

What a script can read from wl, and how it changes between versions.

## Schemas and versions

Commands with `--json` print one object, identified by its `schema` field, such as
`wholeloop/status@3` or `wholeloop/error@1`. The package ships the matching JSON Schemas
under [`schemas/`](../../schemas/), one file per versioned name. A schema describes every field
that version can emit, including which ones may be absent.

Adding an optional field keeps the version. Removing or renaming a field, or changing its
type or meaning, requires the next version. A command may offer both versions for one
release when a consumer needs time to switch. Readers can ignore optional fields introduced
after the schema copy they use.

New events use `wholeloop/event@3`. A minimum can come from `flow`, which also appears in
`status@3`, `run@2`, `review-run@2` and `plan-review@2`. Both older event formats remain readable
against their published schemas. `config@2` adds `flow` as a source and `setup@2` as a question.
If a line fails validation, it is skipped during
projection. `wl status` and `wl doctor` report the run and line, also under `invalidEvents`
in JSON. An incomplete final line from an interrupted append is tolerated.

Run `npm run schemas` after changing a contract. The gate checks the published files against
their declarations and compares them with committed versions.

<!-- navigation: npm run docs writes it -->

---

[← Files](files.md) · [All the pages](../pages.md) · [Interface reference →](interfaces.md)
