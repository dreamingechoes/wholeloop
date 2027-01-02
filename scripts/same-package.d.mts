export type MayDiffer = Record<string, { what: string; why: string }>
export interface Difference {
  path: string
  how: string
  accepted: boolean
}
export function entriesOf(
  file: string,
): Map<string, { kind: string; mode: number; link: string; body: Buffer }>
export function allowedIn(list: MayDiffer): MayDiffer
export function differences(
  before: string,
  after: string,
  list: MayDiffer,
): { from: string; to: string; files: number; found: Difference[] }
export function report(
  before: string,
  after: string,
  list: MayDiffer,
): { same: boolean; lines: string[] }
