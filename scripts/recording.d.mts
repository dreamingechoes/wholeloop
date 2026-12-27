export interface Piece {
  at: number
  text: string
}
interface Run {
  column: number
  text: string
  name: string
}
export function screens(pieces: readonly Piece[]): { at: number; rows: Run[][] }[]
export function paces(shown: readonly { rows: Run[][] }[], seconds: number): number[]
export function terminalSvg(recording: {
  title: string
  says: string
  pieces: readonly Piece[]
  columns: number
  lines: number
  seconds: number
}): string
