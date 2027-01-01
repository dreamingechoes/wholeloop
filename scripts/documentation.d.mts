interface DescribedForm {
  name: string
  usage: string
  does: string
  lines: readonly string[]
  explained: readonly { option: string; text: string }[]
  example?: string | undefined
  schemas?: readonly string[] | undefined
}
export interface DescribedCommand {
  summary: string
  negative?: string | undefined
  class?: string | null
  forms: readonly DescribedForm[]
}
export interface DescribedSetting {
  default: string
  who: string
  class?: string | null
  takes(value: string): boolean
}
interface Moment {
  title: string
  commands: readonly string[]
}
export function commandDocument(
  commands: Record<string, DescribedCommand>,
  moments: readonly Moment[],
): string
export function commandPage(name: string, command: DescribedCommand, page?: string): string
export function commandPageProblems(path: string, text: string): string[]
type Classes = Record<string, Partial<Record<string, readonly string[]>>>
export function stabilityDocument(
  text: string,
  stability: Classes,
  options: Readonly<Record<string, readonly string[]>>,
): string
export function stabilityProblems(
  stability: Classes,
  there: Record<string, readonly string[]>,
): string[]
export function extensionDocument(text: string, adapter: string, recipe: string): string
export function brokenLinks(root: string, file: string, text: string): string[]
export function formLinks(root: string, file: string, text: string): string[]
export function settingProblems(root: string, settings: Record<string, DescribedSetting>): string[]
export function skillProblems(root: string, skills: Record<string, readonly string[]>): string[]
export function documentationProblems(
  root: string,
  commands: Record<string, DescribedCommand>,
  moments: readonly Moment[],
): string[]
