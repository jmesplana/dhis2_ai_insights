// Version 1 stored a recoverable credential here. Never read or migrate it.
export function clearLegacyKey() {
  try {
    localStorage.removeItem('dhis2-ai-insights-api-key')
    return true
  } catch {
    return false
  }
}
