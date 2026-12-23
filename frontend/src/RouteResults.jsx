import { useState } from 'react'
import { Alert, Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded'
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded'
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded'
import ShieldOutlined from '@mui/icons-material/ShieldOutlined'
import StraightenRounded from '@mui/icons-material/StraightenRounded'
import { formatDate, formatDuration, formatMiles, risks } from './format'

const weatherColumns = [['wind', 'Wind risk'], ['rain', 'Rain risk'], ['snow', 'Snow risk']]

export function RiskBadge({ index }) {
  const risk = risks[index]
  return <span className="risk-badge" style={{ color: risk.text, background: risk.tint }}>
    <i style={{ background: risk.color }} />{risk.label}
  </span>
}

function RouteCard({ route, recommended, color, selected, onSelect }) {
  return (
    <Paper className={'panel route-card' + (selected ? ' route-selected' : '')} elevation={0}
      component="button" type="button" aria-pressed={selected} onClick={onSelect}
      style={{ '--route-color': color }}>
      <div className="route-card-top">
        <span className="route-name"><i />{route.name}</span>
        {recommended && <span className="recommendation-badge"><ShieldOutlined /> Recommended</span>}
        {!recommended && <ArrowForwardRounded className="route-arrow" />}
      </div>
      <div className="route-metrics">
        <span><AccessTimeRounded />{formatDuration(route.duration_seconds)}</span>
        <span><StraightenRounded />{formatMiles(route.distance_miles)} mi</span>
      </div>
      <div className="route-arrival">ETA {formatDate(route.arrival)}</div>
      <div className="exposure" aria-label="Risk mileage breakdown">
        {risks.filter((risk) => route.summary.risk_miles[risk.id] > 0).map((risk) =>
          <span key={risk.id} style={{ background: risk.color, flexGrow: route.summary.risk_miles[risk.id] }}
            title={risk.label + ' · ' + formatMiles(route.summary.risk_miles[risk.id]) + ' mi'} />,
        )}
      </div>
      <div className="card-bottom">
        <RiskBadge index={route.summary.peak_risk} />
        <span>{formatMiles(route.summary.risk_miles.severe)} mi severe</span>
        <span>{formatMiles(route.summary.risk_miles.high)} mi high</span>
      </div>
      {route.notices.length > 0 && <div className="route-notice">Routing restriction</div>}
    </Paper>
  )
}

export default function RouteResults({ plan, activeId, onSelect, colors }) {
  const [showTable, setShowTable] = useState(false)
  const route = plan.routes.find((candidate) => candidate.id === activeId) ?? plan.routes[0]
  const { route_id: recommended, reason } = plan.recommendation
  return (
    <section className="results" aria-labelledby="results-heading">
      <div className="results-heading">
        <div>
          <Typography component="h2" variant="h2" id="results-heading">Route comparison</Typography>
          <p>{plan.routes.length} {plan.routes.length === 1 ? 'option' : 'options'} · Weather evaluated at checkpoint ETAs</p>
        </div>
        {recommended && <span className="ranking-reason"><ShieldOutlined fontSize="small" />{reason}</span>}
      </div>
      {!recommended && <Alert severity="error" sx={{ mb: 2 }}>No route recommended. {reason}</Alert>}
      {plan.warnings.map((warning) => <Alert key={warning} severity="info" sx={{ mb: 2 }}>{warning}</Alert>)}
      <div className="route-cards">
        {plan.routes.map((item) => <RouteCard key={item.id} route={item} color={colors[item.id]}
          selected={route.id === item.id} recommended={recommended === item.id} onSelect={() => onSelect(item.id)} />)}
      </div>
      <div className="checkpoint-section">
        <Button color="primary" variant="text" aria-expanded={showTable} aria-controls="checkpoint-table"
          endIcon={<ExpandMoreRounded sx={{ transform: showTable ? 'rotate(180deg)' : undefined }} />}
          onClick={() => setShowTable(!showTable)}>
          {showTable ? 'Hide' : 'View'} {route.name} checkpoints ({route.checkpoints.length})
        </Button>
        {route.notices.map((notice) => <Alert key={notice} severity="warning">{notice}</Alert>)}
        {showTable && (
          <TableContainer id="checkpoint-table" component={Paper} elevation={0} className="panel">
            <Table size="small" aria-label={route.name + ' weather checkpoints'}>
              <TableHead><TableRow>
                <TableCell>Mile</TableCell><TableCell>ETA</TableCell><TableCell>Risk</TableCell>
                {weatherColumns.map(([name, label]) => (
                  <TableCell key={name}>{label}</TableCell>
                ))}
              </TableRow></TableHead>
              <TableBody>
                {route.checkpoints.map((point) => (
                  <TableRow key={point.mile}>
                    <TableCell>{formatMiles(point.mile)}</TableCell><TableCell>{formatDate(point.eta)}</TableCell>
                    <TableCell><RiskBadge index={point.risk} /></TableCell>
                    {weatherColumns.map(([name]) => (
                      <TableCell key={name}><RiskBadge index={point.condition_risks[name]} /></TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </div>
    </section>
  )
}
