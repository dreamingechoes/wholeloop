// Host output can contain masked or exposed tokens. Both hosts keep the evidence of a failure without
// the credentials that are easy to recognize.
export function hostText(text: string) {
  return text
    .replace(/(Bearer\s+|[?&](?:token|key)=)\S+/gi, '$1<hidden>')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|glpat-[\w-]+)/g, '<hidden>')
    .replace(/(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1<hidden>@')
    .replace(/((?:TOKEN|API_KEY|SECRET|PASSWORD)\s*=\s*)[^\s]+/gi, '$1<hidden>')
}
