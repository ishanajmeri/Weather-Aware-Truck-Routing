import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button, Dialog, DialogContent, DialogTitle, IconButton,
  Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material'
import CloseRounded from '@mui/icons-material/CloseRounded'
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded'
import RouteRounded from '@mui/icons-material/RouteRounded'
import { requestJson } from './api'
import CorridorMap from './CorridorMap'
import { localDateTime, risks, routeColors } from './format'
import RouteResults from './RouteResults'
import TripForm from './TripForm'

const blankForm = {
  origin: 'Ahmedabad, Gujarat, India',
  destination: 'Surat, Gujarat, India',
  origin_id: null,
  destination_id: null,
  departure: localDateTime(Date.now() + 3_600_000),
  load_lb: 36000,
  interval_miles: 25,
}

const thresholds = [
  ['Low', '<25', '<0.10', '<0.5'],
  ['Moderate', '25–<35', '0.10–<0.25', '0.5–<1.0'],
  ['High', '35–<45', '0.25–<0.50', '1.0–<2.0'],
  ['Severe', '45–<55', '0.50–1.00', '2.0–3.0'],
  ['No Travel', '≥55', '>1.00', '>3.0'],
]

function RiskGuide({ open, close }) {
  return (
    <Dialog open={open} onClose={close} aria-labelledby="risk-guide-title" maxWidth="sm" fullWidth>
      <DialogTitle id="risk-guide-title" className="guide-title">
        Weather risk guide
        <IconButton onClick={close} aria-label="Close risk guide" size="small"><CloseRounded /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <p>Each checkpoint uses the highest risk across wind, rain and snow at its estimated arrival time.</p>
        <div className="guide-table">
          <Table size="small" aria-label="Weather risk thresholds">
            <TableHead><TableRow>
              {['Risk', 'Wind (mph)', 'Rain (in/hr)', 'Snow (in/hr)'].map((entry) => <TableCell key={entry}>{entry}</TableCell>)}
            </TableRow></TableHead>
            <TableBody>
              {thresholds.map((row, index) => <TableRow key={row[0]}>
                <TableCell><span className="guide-risk"><i style={{ background: risks[index].color }} />{row[0]}</span></TableCell>
                {row.slice(1).map((entry) => <TableCell key={entry}>{entry}</TableCell>)}
              </TableRow>)}
            </TableBody>
          </Table>
        </div>
        <h3>Load rules</h3>
        <ul>
          <li>45–&lt;55 mph with more than 30,000 lb is No Travel.</li>
          <li>35–&lt;45 mph with more than 40,000 lb is Severe.</li>
        </ul>
        <h3>Route ranking</h3>
        <p>Eligible routes are compared by Severe miles, High miles, distance-weighted average risk, then travel time. A No Travel checkpoint or critical routing notice makes a route ineligible.</p>
        <p>Checkpoint dots show risk at your ETA. The heatmap shows the forecast at the selected hour after departure.</p>
        <p>For mixed precipitation, live forecasts use the total liquid-equivalent amount as an upper bound for rain when calculating risk.</p>
      </DialogContent>
    </Dialog>
  )
}

function Header({ openGuide }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <div className="brand">
          <span className="brand-icon"><RouteRounded /></span>
          <span>Milecast<span className="brand-period">.</span></span>
        </div>
        <div className="header-actions">
          <Button color="inherit" startIcon={<HelpOutlineRounded />} onClick={openGuide} className="guide-button">Risk guide</Button>
        </div>
      </div>
    </header>
  )
}

export default function App() {
  const [form, setForm] = useState(blankForm)
  const [submitted, setSubmitted] = useState(blankForm)
  const [plan, setPlan] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const [hour, setHour] = useState(0)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [guide, setGuide] = useState(false)
  const pending = useRef(null)
  const colors = useMemo(() => plan ? routeColors(plan) : {}, [plan])
  const dirty = Object.keys(form).some((key) => form[key] !== submitted[key])

  const showPlan = (next) => {
    setPlan(next)
    setActiveId(next.recommendation.route_id ?? next.routes[0].id)
    setHour(0)
  }

  useEffect(() => () => pending.current?.abort(), [])

  function updateForm(fields) {
    setError(null)
    setForm(fields)
  }

  async function calculate(event) {
    event.preventDefault()
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setError(null)
    setBusy(true)
    try {
      const next = await requestJson('/api/plan/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ ...form, load_lb: Number(form.load_lb), departure: new Date(form.departure).toISOString() }),
      })
      if (controller.signal.aborted) return
      showPlan(next)
      setSubmitted(form)
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <>
      <Header openGuide={() => setGuide(true)} />
      <main className="main-shell">
        <div className="page-heading">
          <div>
            <Typography component="h1" variant="h1">Weather-aware route planner</Typography>
            <p>Compare truck routes by travel time, load and weather along the way.</p>
          </div>
        </div>
        <div className="workspace">
          <TripForm form={form} setForm={updateForm} onSubmit={calculate} error={error} busy={busy}
            dirty={dirty} hasPlan={Boolean(plan)} />
          <CorridorMap plan={plan} activeId={activeId} colors={colors} onSelect={setActiveId} hour={hour} setHour={setHour} />
        </div>
        {plan && <RouteResults plan={plan} activeId={activeId} onSelect={setActiveId} colors={colors} />}
        <footer className="site-footer">
          <span>Routing and location search by HERE</span>
          <span>Check official alerts and road restrictions before dispatch.</span>
        </footer>
      </main>
      <RiskGuide open={guide} close={() => setGuide(false)} />
    </>
  )
}
