<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Interface reference**

# Interface reference

The types of an adapter and the schema of a recipe, from the code.

## The interfaces

The following blocks are generated from the [adapter source](../../src/install/adapter.ts) and
[recipe schema](../../schemas/recipe@1.json). Run `npm run docs` after changing their sources. The
gate checks the generated text against the declarations.

<details>
<summary>Client adapter interface</summary>

<!-- generated: adapter -->

```ts
// What wl needs to know about a client: where to install, which session it runs in, and how to
// read what that session cost. Everything client-specific lives in adapters/<client>/, so a new
// client is a new folder, not a change here (#4).
import type { Work } from '../shared/silence.js'

export type Scope = 'user' | 'project'

export interface AdapterContext {
  home: string
  env: NodeJS.ProcessEnv
  /** The command's working directory, for settings paths the client resolves relative to it. */
  cwd?: string
  /** The repository root, required for project scope. */
  root: string | null
  /**
   * The client ran in an environment that can still have its records open (#609). A database that is
   * shared with another system has to be copied before it is read.
   */
  elsewhere?: true
}

export interface HeadlessTrace {
  /** Absent when the client supplies no tool history. A directory listing alone is not a file read. */
  inspectedFile?: boolean
  session?: string
  commands: {
    command: string
    refused: boolean
    /** The file or folder a refused file tool was asked to read, as the client named it. */
    read?: string
  }[]
  /** The client's last message, so a question it stopped at can reach the person. */
  message?: string
  error?: string
}

/** Known directories for displaying a refused file access without exposing absolute paths. */
export interface HeadlessTraceContext {
  cwd: string
  roots: readonly string[]
}

interface HeadlessRequest {
  prompt: string
  session?: string
  model?: string
  /** Absolute paths within the step's workspace. Omitted for the supervised smoke turns. */
  writes?: string[]
  cwd?: string
  /** Names shipped by the installed version, used to scope native skill calls. */
  skills?: string[]
  /** Files from the run's common work folder that the current checkout needs to read. */
  reads?: string[]
  /**
   * False for a turn that must not search the web or open its pages, and true for one that has no
   * other source. That one gets no file tools where its client can leave them out, because a page
   * could ask it to send what they show.
   */
  pages?: boolean
  /** Directories outside the workspace the skills read from, such as their references. */
  readDirs?: string[]
  /** The one tool of a server that this turn can use. Only reach() makes one. */
  tool?: TurnTool
}

/** A tool as the person bound it, server.tool. */
export interface NamedTool {
  server: string
  tool: string
}

/** A bound tool that its client just reached, with what the turn needs to leave the rest out. */
export interface TurnTool extends NamedTool {
  /** The other servers of the client, for one that has to turn each of them off by name. */
  others: readonly string[]
  /** The client's own file that declares the server. wl passes its path and never reads a value. */
  file?: string
}

/**
 * How a turn of wl would find a tool (#525). The words of the client stay out of it, because an error
 * of a connection can carry an address or a key.
 */
export type ToolState =
  | {
      state: 'ready'
      use: TurnTool
      /** The client does not say which tools the server has, so a wrong name shows only in a turn. */
      unlisted?: true
    }
  | { state: 'missing' | 'elsewhere' | 'sign-in' | 'failed' | 'no-tool' }

export interface HeadlessClient {
  start(request: HeadlessRequest): { args: string[]; env?: NodeJS.ProcessEnv }
  /**
   * Whether a turn can use this tool and nothing else that is connected. It starts no turn of a
   * model. Optional: a client that cannot limit a turn to one tool leaves it out, and then wl gives
   * it none.
   */
  reach?(tool: NamedTool, context: AdapterContext, limit: number): Promise<ToolState>
  trace(output: string, context?: HeadlessTraceContext): HeadlessTrace
  /**
   * How a turn that stopped working is told from a slow one: the minutes that it can say nothing, longer than
   * any that was measured, and which commands each line opens and closes. Optional: a client that
   * does not say when a command begins leaves it out, and then only its time ends a turn.
   */
  silence?: { minutes: number; working(line: string): Work }
  /**
   * The most output tokens that one answer can have, when the adapter makes the client keep to it. Optional:
   * without it, nobody can say by how much a turn passes its limit.
   */
  longestAnswer?: number
  /**
   * How the client says whether it has an account to work with, without a turn of a model. Optional:
   * a client without it is taken to be ready, and its first turn says otherwise.
   */
  signIn?: { args: string[]; read(output: string): SignIn }
  /**
   * The same turn without the sandbox of the client, for one that cannot start it inside another. It is
   * only used where the wrapper says that its environment is a sandbox (#609).
   */
  insideSandbox?(args: readonly string[]): string[]
  /** The addresses that its turns need, for an environment that lets nothing else through (#609). */
  hosts?: readonly string[]
  /**
   * Whether a turn that ended with this error could not work for a reason that every other task would
   * meet too (#549). Optional: without it, each error is one of the task.
   */
  problem?(error: string, output: string): ClientProblem | undefined
}

/** No sign-in, an allowance that ended until a moment, or a service that does not answer. */
export interface ClientProblem {
  kind: 'sign-in' | 'limit' | 'service'
  until?: string
}

/** What a client says of its own account. */
export type SignIn = 'signed in' | 'signed out' | 'unknown'

/**
 * How a client is allowed to edit the folder that holds the person's specs and build checkouts
 * (#463). The adapter knows the client's format; the core reads, writes and undoes the file.
 */
export interface FolderAccess {
  /** The client's own settings files, the one to change first when several exist. */
  files(context: AdapterContext): string[]
  /** What a person would add by hand, for a file that wl cannot change safely. */
  lines(folder: string): string[]
  /** Whether these settings already let the client edit the folder. */
  allows(settingsText: string, folder: string, context: AdapterContext): boolean
  /** The one insertion that allows it, or null when the file is not one wl can change safely. */
  insertion(settingsText: string, folder: string): { at: number; text: string } | null
}

export interface ClientAdapter {
  id: string
  label: string
  /** Any new version can change how wl works with it, and the person is told before they choose it. */
  experimental?: true
  headless: HeadlessClient
  /** The prompt a person types to invoke a shared skill, with its argument text (#193). */
  invoke(skill: string, args: string): string
  skillsDir(scope: Scope, context: AdapterContext): string
  /** Shared skill directories a client also discovers outside its install location. */
  extraSkillDirs?(context: AdapterContext): string[]
  settingsFile(scope: Scope, context: AdapterContext): string
  /** Other local files that can hold the rule for the same scope (#236). */
  settingsFiles?(scope: Scope, context: AdapterContext): string[]
  /** The one rule that lets skills run wl without asking each time. */
  rule: string
  ruleSnippet: string
  /** Optional permission guidance shown once at installation, without editing settings (#207). */
  installNotes?: readonly string[]
  folderAccess?: FolderAccess
  /** How the person lets wl run outside the client's sandbox, for when wl cannot write (#507). */
  sandboxNote?: string
  /** Repository guidance files this client reads, besides the open AGENTS.md. */
  guidanceFiles: string[]
  /** Names that take precedence over the shared file in a recognised session. */
  guidanceOverrides?: string[]
  /** Whether the settings file text already allows wl. */
  hasRule(settingsText: string): boolean
  /**
   * The id of the client session wl is running in, read from the environment the client gives
   * the commands it runs, or null outside one (#129).
   */
  session(env: NodeJS.ProcessEnv): string | null
  /** Variables the adapter reads so diagnostics and test isolation can follow the registry. */
  environment: {
    sessionVariables: readonly string[]
    configVariables: readonly string[]
    /**
     * What a turn needs to sign in and to reach its model, with a star for several (#608). The checks of
     * a change never receive them.
     */
    signInVariables?: readonly string[]
    /** Files that a new home needs before its first turn, such as the permission to run wl (#609). */
    homeFiles?: Readonly<Record<string, string>>
  }
  /** Process names that identify the client among the command's ancestors (#202). */
  processNames: readonly string[]
  /**
   * The entries of one of the client's sessions, subagents included, in time order, or null when
   * its files are not found (#130). Optional: a client that keeps no local record leaves it out,
   * and wl cost then reports its steps as unknown.
   */
  readSession?(id: string, context: AdapterContext): SessionEntry[] | null
  /**
   * Whether the client's record store is there and readable (#246). With it, a session that
   * reads as nothing has written no records yet, rather than records wl cannot read.
   */
  canReadStore?(context: AdapterContext): boolean
  /** Configured MCP server names only, without connecting to them or reading their secrets (#309). */
  mcpServers?(context: AdapterContext): string[]
  /** Completed calls to a named MCP tool. Null means the result is unavailable in this client. */
  readToolCalls?(
    id: string,
    tool: string,
    since: number,
    context: AdapterContext,
  ): ToolCall[] | null
  /**
   * Every tool of a server that the session used, subagents included, and web for the client's own
   * search and page reader (#511). Null means that its records cannot be read.
   */
  toolsUsed?(id: string, since: number, context: AdapterContext): ToolsUsed | null
  toolResultNote?: string
  /** Client-specific doctor findings, such as permission defaults the rule alone does not show. */
  doctorFindings?(context: AdapterContext): { name: string; ok: boolean; detail: string }[]
  /**
   * The client's sessions in a repository with an entry between two times, nearest to the first
   * time first, for steps recorded before events named their session (#130).
   */
  findSessions?(root: string, from: Date, to: Date, context: AdapterContext): string[]
}

export interface ToolsUsed {
  /** Named as server.tool. */
  calls: { tool: string; failed: boolean }[]
  /** Servers that the session could have called without a record of it. */
  hidden: string[]
}

/** The client's own record binds the arguments and result to the same call (#310). */
export interface ToolCall {
  id: string
  at: string
  args: unknown
  result: unknown
  failed: boolean
}

/** Tokens one model response used, as the client recorded them. */
export interface TokenUsage {
  output: number
  input: number
  cacheWrite: number
  cacheRead: number
}

/**
 * One entry of a client's session, reduced to what wl cost measures, so the core never parses a
 * client's own format.
 */
export interface SessionEntry {
  /** ISO time the client recorded. */
  at: string
  /**
   * person: a message the person wrote or a command they ran. agent: a model response, or part of
   * one. other: anything else, such as tool results, text the client injects or subagent prompts.
   */
  role: 'person' | 'agent' | 'other'
  /** For a person's message that invoked a skill, its name, such as wl-build. */
  skill?: string
  /**
   * An answer the person gave through the client's question tool (#275). It stays `other`, so
   * wl cost keeps counting written messages only, but a decision may rest on it.
   */
  answer?: true
  /** A question the client records in the main conversation. */
  question?: true
  /** For agent entries, the response's id: a response split over several entries counts once. */
  message?: string
  /** For agent entries, the model that answered, as the client names it. */
  model?: string
  /** For agent entries, the tool calls the entry makes. */
  toolCalls?: number
  /** For agent entries, the response's token usage. */
  usage?: TokenUsage
  /** Subagent entries carry a stable thread id so one thread spanning steps counts once (#205). */
  subagent?: true
  subagentId?: string
}
```

<!-- end: adapter -->

</details>

<details>
<summary>Recipe schema</summary>

<!-- generated: recipe -->

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "wholeloop/recipe@1",
  "type": "object",
  "properties": {
    "note": {
      "type": "string"
    },
    "values": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "string"
      },
      "minProperties": 0
    },
    "defaults": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "string"
      },
      "minProperties": 0
    },
    "variables": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "string"
      },
      "minProperties": 0
    },
    "bindings": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": {
        "type": "object",
        "properties": {
          "channel": {
            "enum": ["command", "person", "client-tool", "tool", "repository-skill", "none"]
          },
          "source": {
            "type": "string"
          },
          "tool": {
            "type": "object",
            "properties": {
              "args": {
                "type": "string"
              },
              "value": {
                "type": "string"
              },
              "fields": {
                "type": "object",
                "properties": {},
                "required": [],
                "additionalProperties": {
                  "type": "string"
                },
                "minProperties": 0
              }
            },
            "required": ["args", "value"],
            "additionalProperties": false
          },
          "value": {
            "type": "string"
          },
          "change": {
            "type": "string"
          },
          "about": {
            "type": "string"
          }
        },
        "required": ["channel"],
        "additionalProperties": false
      },
      "minProperties": 1
    },
    "detect": {
      "type": "object",
      "properties": {
        "mcp": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "cli": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "files": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "dependencies": {
          "type": "object",
          "properties": {
            "package.json": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "Gemfile": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "pyproject.toml": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "go.mod": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [],
          "additionalProperties": false
        }
      },
      "required": [],
      "additionalProperties": false
    }
  },
  "required": ["bindings", "detect"],
  "additionalProperties": false
}
```

<!-- end: recipe -->

</details>

<!-- navigation: npm run docs writes it -->

---

[← JSON contracts](contracts.md) · [All the pages](../pages.md) · [Write a recipe →](../extending/recipe.md)
