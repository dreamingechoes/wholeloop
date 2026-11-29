// The skills embedded at build time: for each skill, its files by path inside the skill folder.
declare const __WL_SKILLS__: Record<string, Record<string, string>>

export const SKILLS: Readonly<Record<string, Readonly<Record<string, string>>>> = __WL_SKILLS__
