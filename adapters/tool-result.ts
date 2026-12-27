// Some clients keep an MCP content envelope and others keep the text block alone.

/** What a tool answered, without the envelope that some clients put around the answer. */
export function toolResult(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result
  const wrapper = result as Record<string, unknown>
  if (Object.hasOwn(wrapper, 'structuredContent')) return wrapper.structuredContent
  if (Object.hasOwn(wrapper, 'structured_content')) return wrapper.structured_content
  const content = Array.isArray(result) ? result : wrapper.content
  if (!Array.isArray(content)) return result
  const blocks = content.flatMap((block) =>
    block?.type === 'text' && typeof block.text === 'string' ? [block.text] : [],
  )
  return blocks.length ? blocks.join('\n') : undefined
}
