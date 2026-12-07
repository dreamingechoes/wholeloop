// What the install logic needs to know about a client. Everything client-specific lives in
// adapters/<client>/, so a new client is a new folder, not a change here (#4).
export type Scope = 'user' | 'project'

export interface AdapterContext {
  home: string
  env: NodeJS.ProcessEnv
  /** The repository root, required for project scope. */
  root: string | null
}

export interface ClientAdapter {
  id: string
  label: string
  skillsDir(scope: Scope, context: AdapterContext): string
  settingsFile(scope: Scope, context: AdapterContext): string
  /** The one rule that lets skills run wl without asking each time. */
  rule: string
  ruleSnippet: string
  /** Repository guidance files this client reads, besides the open AGENTS.md. */
  guidanceFiles: string[]
  /** Whether the settings file text already allows wl. */
  hasRule(settingsText: string): boolean
  /**
   * The id of the client session wl is running in, read from the environment the client gives
   * the commands it runs, or null outside one (#129).
   */
  session(env: NodeJS.ProcessEnv): string | null
}
