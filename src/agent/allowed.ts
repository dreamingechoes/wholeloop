// Which calls of an environment are answered (#609). The rules of a headless step decide what can change,
// and these decide what can be read: only the run of the turn, because the records of the others stay out.

/** They read one run, which they name first. */
const OWN = ['status', 'log', 'cost', 'next']
/** They read this machine or the work of others. */
const MACHINE = ['doctor', 'view', 'policy', 'config', 'setup', 'factory', 'answer', 'open']

/** Why a call is not answered, or undefined when the rules of its step decide. */
export function refusedCall(
  [command = '', target]: readonly string[],
  slug: string | undefined,
): string | undefined {
  if (OWN.includes(command) && (!slug || target !== slug))
    return `A turn in an environment can only read its own run${slug ? `: wl ${command} ${slug}` : ''}.`
  if (MACHINE.includes(command))
    return `A turn in an environment cannot use wl ${command}, because it is not about its run.`
  return undefined
}
