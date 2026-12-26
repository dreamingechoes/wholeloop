// Writes the page of wl view with its data (#601), in the folder of the records.
import { pathToFileURL } from 'node:url'
import { writeViewFile } from '../state/store.js'
import type { PageData } from './page/model.js'
import { tidy } from './stopped.js'

/** The page as scripts/page.mjs builds it, with a place for its data. */
declare const __WL_PAGE__: string

/**
 * The data is JSON in an element that the browser does not run. Without a "<" in it, no title or
 * error can end that element and go on as HTML.
 */
export const pageWith = (data: PageData): string =>
  __WL_PAGE__.replace('__DATA__', () => JSON.stringify(data).replaceAll('<', '\\u003c'))

/** An app needs the whole path of a project. A page is only read, and can be shown to somebody. */
export function writePage(
  store: string,
  data: PageData,
  env: NodeJS.ProcessEnv,
): { file: string; address: string } {
  const file = writeViewFile(store, 'index.html', pageWith(tidy(data, env)))
  return { file, address: pathToFileURL(file).href }
}
