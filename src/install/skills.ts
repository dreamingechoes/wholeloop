// The skills embedded at build time, keyed by name.
declare const __WL_SKILLS__: Record<string, string>

export const SKILLS: Readonly<Record<string, string>> = __WL_SKILLS__
