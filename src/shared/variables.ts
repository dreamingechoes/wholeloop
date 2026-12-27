// The variables that a turn without a person and the code of its change receive (#608). A terminal often
// holds the tokens of its owner, and almost no change needs one, so only the names in a list go on.

/** What any program needs, and where a machine keeps its tools. None of them holds a secret. */
const BASE = [
  ...['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'PWD', 'INIT_CWD', 'TMPDIR', 'TMP', 'TEMP'],
  ...['LANG', 'LANGUAGE', 'LC_*', 'TZ', 'TERM', 'COLORTERM', 'COLUMNS', 'LINES'],
  ...['CI', 'NO_COLOR', 'FORCE_COLOR', 'PORT', 'HOST', 'WHOLELOOP_*'],
  ...['XDG_*_HOME', 'XDG_*_DIRS', 'XDG_RUNTIME_DIR', 'ZDOTDIR'],
  ...['NODE_ENV', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_VERSION'],
  ...['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR'],
  ...['ASDF_*', 'MISE_*_DIR', 'NVM_DIR', 'NVM_BIN', 'FNM_DIR', 'FNM_MULTISHELL_PATH', 'VOLTA_HOME'],
  ...['PNPM_HOME', 'COREPACK_HOME', 'BUN_INSTALL', 'DENO_DIR', 'JAVA_HOME', 'ANDROID_HOME'],
  ...['GOPATH', 'GOROOT', 'GOBIN', 'CARGO_HOME', 'RUSTUP_HOME', 'GEM_HOME', 'GEM_PATH'],
  ...['RBENV_ROOT', 'PYENV_ROOT', 'VIRTUAL_ENV', 'POETRY_HOME', 'MIX_HOME', 'HEX_HOME'],
  ...['HOMEBREW_PREFIX', 'HOMEBREW_CELLAR', 'HOMEBREW_REPOSITORY', 'DOCKER_HOST', 'DOCKER_CONTEXT'],
  // A build commits with wl from inside its turn, and the commit is the person's.
  ...['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'],
  ...['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_NOSYSTEM', 'GNUPGHOME'],
]
/** A network that needs one gives no answer without it. An address with a password is a credential. */
const PROXIES = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']
const CREDENTIAL =
  /TOKEN|SECRET|PASS(?:WORD|WD|PHRASE)|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIAL|WEBHOOK|_AUTH(?:_|$)|_PAT$|^SSH_AUTH_SOCK$/i

/** Tells every wl of a turn, and wl itself around it, which names the checks of the change receive. */
export const CHECK_VARIABLES = 'WHOLELOOP_CHECK_VARIABLES'
/** A name, or the start of several with a star. */
export const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*\*?$/

/**
 * A test for the names of variables from a list where `*` stands for any ending or beginning. It is
 * about the whole name.
 */
export const matches = (patterns: readonly string[]) => {
  const exact = new Set(patterns.filter((pattern) => !pattern.includes('*')))
  const loose = patterns
    .filter((pattern) => pattern.includes('*'))
    .map((pattern) => new RegExp(`^${pattern.replaceAll('*', '\\w*')}$`))
  return (name: string) => exact.has(name) || loose.some((pattern) => pattern.test(name))
}

const inBase = matches(BASE)
const inProxies = matches(PROXIES)

/** Only what the names and any program need. The values stay as they are. */
export function pick(env: NodeJS.ProcessEnv, names: readonly string[]): NodeJS.ProcessEnv {
  const named = matches(names)
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name, value]) =>
        value !== undefined &&
        (inBase(name) ||
          named(name) ||
          (inProxies(name.toUpperCase()) && !/\/\/[^/]*@/.test(value))),
    ),
  )
}

/** The environment around a turn, which says what its checks receive. Without names, it is whole. */
export const withCheckNames = (
  env: NodeJS.ProcessEnv,
  names: readonly string[] | undefined,
): NodeJS.ProcessEnv => {
  const { [CHECK_VARIABLES]: _, ...rest } = env
  return names ? { ...rest, [CHECK_VARIABLES]: names.join(',') } : rest
}

/** The names that the checks of this environment receive besides the usual ones, when it has a list. */
export const checkNames = (env: NodeJS.ProcessEnv) =>
  env[CHECK_VARIABLES]?.split(',').filter(Boolean)

/**
 * What the code of a change receives. The sign-in of the client is not in it, because the names are
 * only the ones that the person gave.
 */
export function checkVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const names = checkNames(env)
  if (!names) return env
  const { [CHECK_VARIABLES]: _, ...rest } = env
  return pick(rest, names)
}

/** The names that stay out, those that look like a credential apart. */
export function leftOut(env: NodeJS.ProcessEnv, kept: NodeJS.ProcessEnv) {
  const out = Object.keys(env)
    .filter((name) => env[name] !== undefined && !(name in kept))
    .sort()
  return {
    credentials: out.filter((name) => CREDENTIAL.test(name)),
    others: out.filter((name) => !CREDENTIAL.test(name)),
  }
}
