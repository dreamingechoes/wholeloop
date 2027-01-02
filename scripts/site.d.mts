export function pageCommands(html: string): string[]
export function siteProblems(root: string, html: string, css: string): string[]
export function writeSite(root: string, to: string, tag?: string): { version: string; page: string }
