// Network chunks can split both lines and UTF-8 characters.
async function* readLines(body) {
  if (!body) throw new Error('The AI service returned an empty stream.')
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      const lines = (pending + (value || '')).split('\n')
      pending = done ? '' : lines.pop()
      for (const line of lines) if (line.trim()) yield line.trim()
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

// Ollama sends a JSON record per line.
export async function readOllamaStream(body, onText) {
  let text = ''
  for await (const line of readLines(body)) {
    const part = JSON.parse(line)
    if (part.error) throw new Error('Ollama stopped generating. Check the model and try again.')
    const token = part.message?.content
    if (typeof token === 'string' && token) onText(text += token)
    if (part.done === true) return { message: { content: text } }
  }
  throw new Error('Ollama disconnected before finishing the answer.')
}

// OpenAI and Anthropic send server-sent events. Returns text only after the closing event.
export async function readEventStream(body, onText) {
  let text = ''
  let finished = false
  for await (const line of readLines(body)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (data === '[DONE]') return text
    const part = JSON.parse(data)
    if (part.error || part.type === 'error') throw new Error('The AI service stopped generating. Please try again.')
    if (part.type === 'message_stop') return text
    const choice = part.choices?.[0]
    if (choice?.finish_reason) finished = true
    const token = choice ? choice.delta?.content :
      part.type === 'content_block_delta' && part.delta?.type === 'text_delta' ? part.delta.text : ''
    if (typeof token === 'string' && token) onText(text += token)
  }
  if (finished) return text
  throw new Error('The AI service disconnected before finishing the answer.')
}
