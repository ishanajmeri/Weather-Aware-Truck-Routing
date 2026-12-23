import { useEffect, useMemo, useState } from 'react'
import { Autocomplete, CircularProgress, InputAdornment, TextField } from '@mui/material'
import { requestJson } from './api'

const MIN_QUERY_LENGTH = 3
const DEBOUNCE_MS = 300

export default function LocationInput({ id, text, placeId, onChange, icon, error }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState({ query: '', suggestions: [], failed: false })
  const selected = useMemo(() => placeId ? { id: placeId, label: text } : null, [placeId, text])
  const query = open && text.trim().length >= MIN_QUERY_LENGTH ? text.trim() : ''
  const current = search.query === query ? search : null
  const loading = Boolean(query && !current)
  const options = query && current ? current.suggestions : []

  useEffect(() => {
    if (!query) return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ q: query })
      try {
        const { suggestions } = await requestJson('/api/locations/?' + params, { signal: controller.signal })
        if (!controller.signal.aborted) setSearch({ query, suggestions, failed: false })
      } catch {
        if (!controller.signal.aborted) setSearch({ query, suggestions: [], failed: true })
      }
    }, DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  let hint
  if (open) {
    if (!query) hint = 'Type at least 3 characters to search.'
    else if (current?.failed) hint = 'Suggestions are unavailable. You can enter a full address.'
    else if (current && !options.length) hint = 'No suggestions. Try adding a city or state.'
  }

  return (
    <Autocomplete
      id={id}
      freeSolo
      forcePopupIcon
      fullWidth
      options={options}
      filterOptions={(suggestions) => suggestions}
      getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
      getOptionKey={(option) => typeof option === 'string' ? option : option.id}
      isOptionEqualToValue={(option, value) => option.id === value?.id}
      value={selected}
      inputValue={text}
      open={open}
      loading={loading}
      loadingText="Searching locations…"
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      onInputChange={(_, input, reason) => {
        if (reason === 'input') onChange(input, null)
      }}
      onChange={(_, choice) => {
        if (typeof choice === 'string') onChange(choice, null)
        else onChange(choice?.label ?? '', choice?.id ?? null)
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          required
          placeholder="City or address"
          error={Boolean(error)}
          helperText={error || hint}
          slotProps={{
            htmlInput: { ...params.inputProps, autoComplete: 'off', maxLength: 200 },
            input: {
              ...params.InputProps,
              startAdornment: <InputAdornment position="start">{icon}</InputAdornment>,
              endAdornment: <>{loading && <CircularProgress size={15} aria-label="Searching locations" />}{params.InputProps.endAdornment}</>,
            },
          }}
        />
      )}
    />
  )
}
