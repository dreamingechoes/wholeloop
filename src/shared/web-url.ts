// Deployment URLs may come from a code host and their origins enter a shell command.

/**
 * An address that can be printed in a command and opened, or null. It refuses one with a user or a
 * password, and a host with characters that a shell would read.
 */
export function webUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null
    return /^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/i.test(url.hostname) ? url : null
  } catch {
    return null
  }
}
