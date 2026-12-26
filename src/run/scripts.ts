// A script that a model writes in the command itself, known by its shape so that no language has to
// be listed. It is only looked for when nobody is there: the client refused it, so it never ran.

/** Stands for a whole call that runs a script. No shell command can be written like this. */
export const SCRIPT = '\0script'

// What acts on Git, on files, with more permissions or on another machine asks for more than a look,
// also when it takes its instructions the same way.
const BARRED = new Set(
  'git wl sudo doas su ssh rm cp mv mkdir ln chmod chown find xargs tee cat patch'.split(' '),
)
const TEXT = String.raw`'[^']*'|"(?:\\[\s\S]|[^"\\])*"`
const VARIABLES = String.raw`(?:[A-Za-z_]\w*=[\w.,:/@%+-]*[ \t]+)*`
// A program can come after others, as in "uv run python -c".
const PROGRAM = String.raw`[\w./@+-]+(?:[ \t]+[\w./@:=+-]+){0,6}?`
const OPTION = String.raw`(?:-[lnpaF]{0,3}[ceErp]|--?(?:eval|print|[Cc]ommand|execute)|eval)(?:[ \t]+|=)`
const REST = String.raw`(?:[ \t]+(?:[\w./:@,+=%-]+|${TEXT}))*`
const START = String.raw`(?<start>^|[;|&\n])(?<space>[ \t]*)${VARIABLES}`
const END = String.raw`(?=[ \t]*(?:$|[;|&\n]|2>&1|[12&]?>[ \t]*/dev/null))`

const INLINE = new RegExp(
  `${START}(?<program>${PROGRAM})[ \\t]+${OPTION}(?<code>${TEXT})${REST}${END}`,
  'g',
)
// awk and sed take their script without an option.
const FILTER = new RegExp(
  `${START}(?<program>(?:[gmn]?awk|sed)(?:[ \\t]+-[^\\s'"]*)*)(?:[ \\t]*(?:${TEXT}))*[ \\t]+(?<code>${TEXT})${REST}${END}`,
  'g',
)
const HEREDOC = new RegExp(
  String.raw`${START}(?<program>${PROGRAM})[ \t]*<<-?[ \t]*(?<quote>['"]?)(?<name>\w+)\k<quote>(?<rest>[^\n]*)\n(?<code>(?:[\s\S]*?\n)?)[ \t]*\k<name>(?=[ \t]*(?:\n|$))`,
  'g',
)

type Parts = Record<'start' | 'space' | 'program' | 'code' | 'quote' | 'rest', string | undefined>

function isScript(whole: string, { program = '', code = '', quote }: Parts): boolean {
  const words = program.split(/\s+/)
  // Inside double quotes, or in a heredoc without quotes, the shell runs a substitution first.
  const open = quote === undefined ? code.startsWith('"') : !quote
  return (
    !words.some((word) => BARRED.has(word.replace(/^.*\//, ''))) &&
    // The option that sed, perl and ruby have to edit files in place.
    !words.some((word) => /^-\w*i|^--in-place/.test(word)) &&
    !/\bgit\b/.test(whole) &&
    // One word is a name or a value, not a script.
    /[\s(;]/.test(code) &&
    !(open && /`|\$\(/.test(code))
  )
}

/** The command with a mark where a whole call runs a script. Anything else stays as it was. */
export function markScripts(command: string): string {
  return [HEREDOC, INLINE, FILTER].reduce(
    (text, shape) =>
      text.replace(shape, (whole: string, ...found: unknown[]) => {
        const parts = found.at(-1) as Parts
        return isScript(whole, parts)
          ? `${parts.start}${parts.space}${SCRIPT}${parts.rest ?? ''}`
          : whole
      }),
    command,
  )
}
