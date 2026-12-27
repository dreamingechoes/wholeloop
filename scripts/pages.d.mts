export const INDEX: string
export const LIST: string
export function anchorOf(title: string): string
export function pagesOf(root: string): { title: string; path: string }[]
export function pageDocument(root: string, path: string, text: string): string
export function documentPages(root: string): string[]
export function pageProblems(root: string, generated: readonly string[]): string[]
export function missingPages(root: string, folders: readonly string[]): string[]
