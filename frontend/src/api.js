export async function requestJson(url, options) {
  const response = await fetch(url, options)
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) {
    const detail = payload?.detail
    const error = new Error(typeof detail === 'string' ? detail : 'The planner could not complete this request. Try again.')
    if (payload && !detail) {
      error.fields = Object.fromEntries(
        Object.entries(payload).map(([field, messages]) => [field, Array.isArray(messages) ? messages[0] : messages]),
      )
    }
    throw error
  }
  return payload
}
