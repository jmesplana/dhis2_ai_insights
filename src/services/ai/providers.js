export const providers = [
  { id: 'ollama', label: 'Ollama (local)', format: 'ollama' },
  { id: 'openai', label: 'OpenAI', route: 'AI_OPENAI', format: 'chat' },
  { id: 'azure', label: 'Azure AI Foundry', route: 'AI_AZURE', format: 'chat' },
  { id: 'azureClaude', label: 'Azure AI Foundry · Claude', route: 'AI_AZURE_CLAUDE', format: 'messages' },
  { id: 'anthropic', label: 'Anthropic (Claude)', route: 'AI_ANTHROPIC', format: 'messages' },
  { id: 'hosted', label: 'Ollama (hosted)', route: 'AI_OLLAMA', format: 'ollama' }
]

export function getProvider(id) {
  const provider = providers.find(option => option.id === id)
  if (!provider) throw new Error('Select a supported AI provider.')
  return provider
}
