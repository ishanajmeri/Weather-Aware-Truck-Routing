import {
  Alert, Box, Button, CircularProgress, IconButton, InputAdornment, Paper, TextField,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'
import CalendarTodayRounded from '@mui/icons-material/CalendarTodayRounded'
import EastRounded from '@mui/icons-material/EastRounded'
import FmdGoodOutlined from '@mui/icons-material/FmdGoodOutlined'
import MyLocationRounded from '@mui/icons-material/MyLocationRounded'
import RouteRounded from '@mui/icons-material/RouteRounded'
import ScaleOutlined from '@mui/icons-material/ScaleOutlined'
import SwapVertRounded from '@mui/icons-material/SwapVertRounded'
import LocationInput from './LocationInput'

export default function TripForm({ form, setForm, onSubmit, error, busy, dirty, hasPlan }) {
  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value })
  const updateLocation = (key) => (text, id) => setForm({ ...form, [key]: text, [key + '_id']: id })
  const fields = error?.fields ?? {}
  return (
    <Paper className="panel trip-panel" component="section" aria-labelledby="trip-heading" elevation={0}>
      <div className="panel-heading form-heading">
        <span className="section-icon"><RouteRounded fontSize="small" /></span>
        <div>
          <Typography id="trip-heading" component="h2" variant="h3" className="panel-title">Trip details</Typography>
          <p>Set your stops, departure and load.</p>
        </div>
      </div>
      <Box component="form" className="trip-form" onSubmit={onSubmit} aria-busy={busy}>
        <div>
          <label className="field-label" htmlFor="origin">Origin</label>
          <LocationInput id="origin" text={form.origin} placeId={form.origin_id}
            onChange={updateLocation('origin')} error={fields.origin ?? fields.origin_id}
            icon={<MyLocationRounded fontSize="small" />} />
          <div className="destination-stop">
            <label className="field-label" htmlFor="destination">Destination</label>
            <Tooltip title="Swap origin and destination">
              <IconButton className="swap-button" aria-label="Swap origin and destination" size="small"
                onClick={() => setForm({
                  ...form, origin: form.destination, origin_id: form.destination_id,
                  destination: form.origin, destination_id: form.origin_id,
                })}>
                <SwapVertRounded fontSize="small" />
              </IconButton>
            </Tooltip>
            <LocationInput id="destination" text={form.destination} placeId={form.destination_id}
              onChange={updateLocation('destination')} error={fields.destination ?? fields.destination_id}
              icon={<FmdGoodOutlined fontSize="small" />} />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="departure">Departure <span>Local time</span></label>
          <TextField id="departure" type="datetime-local" value={form.departure} onChange={update('departure')} required
            error={Boolean(fields.departure)} helperText={fields.departure}
            slotProps={{ input: { startAdornment:
              <InputAdornment position="start"><CalendarTodayRounded fontSize="small" /></InputAdornment> } }} />
        </div>
        <div>
          <label className="field-label" htmlFor="load">Load weight</label>
          <TextField id="load" type="number" value={form.load_lb} onChange={update('load_lb')} required
            error={Boolean(fields.load_lb)} helperText={fields.load_lb}
            slotProps={{ htmlInput: { min: 0, max: 200000, step: 1 }, input: {
              startAdornment: <InputAdornment position="start"><ScaleOutlined fontSize="small" /></InputAdornment>,
              endAdornment: <InputAdornment position="end">lb</InputAdornment>,
            } }} />
        </div>
        <fieldset className="spacing-field">
          <legend className="field-label">Checkpoint spacing</legend>
          <ToggleButtonGroup aria-label="Checkpoint spacing" fullWidth size="small" exclusive
            value={form.interval_miles} onChange={(_, value) => value && setForm({ ...form, interval_miles: value })}>
            {[10, 25, 50].map((value) => <ToggleButton key={value} value={value}>{value} mi</ToggleButton>)}
          </ToggleButtonGroup>
        </fieldset>
        {error && !error.fields && <Alert severity="error">{error.message}</Alert>}
        {fields.non_field_errors && <Alert severity="error">{fields.non_field_errors}</Alert>}
        <Button className="calculate-button" type="submit" variant="contained" fullWidth disabled={busy}
          endIcon={busy ? <CircularProgress size={16} color="inherit" /> : <EastRounded />}>
          {busy ? 'Calculating…' : 'Calculate routes'}
        </Button>
        {hasPlan && dirty && !busy && <div className="form-note" role="status">Calculate to update the map and rankings.</div>}
      </Box>
    </Paper>
  )
}
