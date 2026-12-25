// A client's words can quote its environment. Known secret values never leave with a notification.
// Whoever has the address of a webhook can write through it, so it is one of them.
const SECRET = /TOKEN|SECRET|PASSW(?:OR)?D|CREDENTIAL|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|WEBHOOK/i
// Shorter values are more likely to be ordinary words than credentials.
const LEAST = 8

export function withoutSecrets(text: string, env: NodeJS.ProcessEnv): string {
  let clean = text
  for (const [name, value] of Object.entries(env))
    if (value && value.length >= LEAST && SECRET.test(name))
      clean = clean.replaceAll(value, '<hidden>')
  return clean.replace(/(Bearer\s+|[?&](?:token|key|secret)=)[^\s&]+/gi, '$1<hidden>')
}
