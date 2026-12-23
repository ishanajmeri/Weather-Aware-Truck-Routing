import { useEffect, useRef, useState } from 'react'
import { Box, IconButton, Paper, Slider, Switch, Tooltip, Typography } from '@mui/material'
import AddRounded from '@mui/icons-material/AddRounded'
import CenterFocusStrongRounded from '@mui/icons-material/CenterFocusStrongRounded'
import MapOutlined from '@mui/icons-material/MapOutlined'
import RemoveRounded from '@mui/icons-material/RemoveRounded'
import ScheduleRounded from '@mui/icons-material/ScheduleRounded'
import WbCloudyOutlined from '@mui/icons-material/WbCloudyOutlined'
import L from 'leaflet'
import { formatDate, formatDuration, formatMiles, risks } from './format'

const heatColors = ['68,155,110', '229,182,52', '236,137,57', '222,73,65', '154,58,126']

function textNode(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

function popupFor(point, name) {
  const root = document.createElement('div')
  root.className = 'map-popup'
  const risk = risks[point.risk]
  const conditions = ['wind', 'rain', 'snow']
    .map((name) => name + ' risk: ' + risks[point.condition_risks[name]].label).join(' · ')
  root.append(
    textNode('strong', name + ' · Mile ' + formatMiles(point.mile)),
    textNode('span', 'ETA ' + formatDate(point.eta)),
    textNode('b', risk.label + (point.factors.length ? ' · ' + point.factors.join(', ') : ' risk')),
    textNode('span', conditions),
  )
  root.querySelector('b').style.color = risk.text
  return root
}

function createHeatmap(map, canvas, checkpoints) {
  const context = canvas.getContext('2d')
  let frame = 0
  let hour = 0
  let enabled = true

  function draw() {
    frame = 0
    const size = map.getSize()
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]))
    if (canvas.width !== Math.round(size.x * ratio) || canvas.height !== Math.round(size.y * ratio)) {
      canvas.width = Math.round(size.x * ratio)
      canvas.height = Math.round(size.y * ratio)
      canvas.style.width = size.x + 'px'
      canvas.style.height = size.y + 'px'
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, size.x, size.y)
    if (!enabled) return

    const center = map.getCenter()
    const metersPerPixel = map.distance(center, map.containerPointToLatLng(map.latLngToContainerPoint(center).add([1, 0])))
    const radius = Math.max(25, Math.min(70, 45_000 / (metersPerPixel || 1)))
    for (const [severity, color] of heatColors.entries()) {
      for (const sample of checkpoints) {
        if (sample.hourly_risk[hour] !== severity) continue
        const { x, y } = map.latLngToContainerPoint(sample.point)
        if (x < -radius || y < -radius || x > size.x + radius || y > size.y + radius) continue
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        const strength = [0.12, 0.24, 0.34, 0.39, 0.44][severity]
        gradient.addColorStop(0, 'rgba(' + color + ',' + strength + ')')
        gradient.addColorStop(0.45, 'rgba(' + color + ',' + (strength * 0.65) + ')')
        gradient.addColorStop(1, 'rgba(' + color + ',0)')
        context.fillStyle = gradient
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      }
    }
  }

  const repaint = () => { if (!frame) frame = requestAnimationFrame(draw) }
  map.on('move zoom resize', repaint)
  return {
    update(nextHour, visible) {
      hour = nextHour
      enabled = visible
      repaint()
    },
    remove() {
      map.off('move zoom resize', repaint)
      cancelAnimationFrame(frame)
      canvas.remove()
    },
  }
}

function addEndpoint(map, location, letter, title, details) {
  const marker = L.marker(location, {
    title,
    alt: title,
    icon: L.divIcon({ className: 'endpoint-pin', html: '<span>' + letter + '</span>', iconSize: [30, 30], iconAnchor: [15, 15] }),
    zIndexOffset: 1000,
  })
  const popup = document.createElement('div')
  popup.className = 'map-popup'
  popup.append(textNode('strong', title), ...details.map((detail) => textNode('span', detail)))
  return marker.bindPopup(popup).addTo(map)
}

function RouteMap({ plan, colors, activeId, onSelect, hour, heatOn }) {
  const [basemapUnavailable, setBasemapUnavailable] = useState(false)
  const root = useRef(null)
  const mapRef = useRef(null)
  const bounds = useRef(null)
  const routeLayers = useRef([])
  const heatmap = useRef(null)
  const setSelected = useRef(onSelect)
  setSelected.current = onSelect

  const fit = () => {
    if (bounds.current) {
      const compact = mapRef.current.getSize().x < 500
      mapRef.current.fitBounds(bounds.current, {
        paddingTopLeft: [44, 36],
        paddingBottomRight: [44, compact ? 60 : 36],
        maxZoom: 11,
        animate: false,
      })
    }
  }

  useEffect(() => {
    const map = L.map(root.current, {
      zoomControl: false, scrollWheelZoom: false, preferCanvas: true, zoomSnap: 0.25,
      minZoom: 2, maxZoom: 18, maxBounds: [[-80, -225], [80, 225]], maxBoundsViscosity: 0.5,
    }).setView([22.10, 73.0], 7)
    mapRef.current = map
    map.attributionControl.setPrefix(false)
    map.createPane('forecast').style.zIndex = 350
    map.getPane('forecast').style.pointerEvents = 'none'
    let disposed = false
    const reportUnavailable = (unavailable) => {
      if (!disposed) setBasemapUnavailable(unavailable)
    }
    import('./basemap')
      .then(({ addBasemap }) => {
        if (!disposed) addBasemap(map, reportUnavailable)
      })
      .catch(() => reportUnavailable(true))
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(root.current)
    return () => {
      disposed = true
      observer.disconnect()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!plan) return undefined
    const map = mapRef.current
    const groups = []
    routeLayers.current = plan.routes.map((route) => {
      const line = L.polyline(route.geometry, { color: colors[route.id], weight: 4, smoothFactor: 0.65 })
      const casing = L.polyline(route.geometry, { color: '#fff', weight: 7, interactive: false, smoothFactor: 0.65 })
      const markers = route.checkpoints.slice(1, -1).map((point) =>
        L.circleMarker(point.point, {
          radius: 4, color: '#fff', weight: 1.5, fillColor: risks[point.risk].color, fillOpacity: 1,
          bubblingMouseEvents: false,
        }).bindPopup(popupFor(point, route.name)).on('click', () => setSelected.current(route.id)),
      )
      const endpoints = [route.checkpoints[0], route.checkpoints.at(-1)]
      line.on('click', (event) => {
        setSelected.current(route.id)
        const summary = document.createElement('div')
        summary.className = 'map-popup'
        summary.append(
          textNode('strong', route.name),
          textNode('span', formatMiles(route.distance_miles) + ' mi · ' + formatDuration(route.duration_seconds)),
          textNode('span', 'ETA ' + formatDate(route.arrival)),
          textNode('b', 'Peak risk · ' + risks[route.summary.peak_risk].label),
        )
        L.popup().setLatLng(event.latlng).setContent(summary).openOn(map)
      })
      const layer = L.layerGroup([casing, line, ...markers]).addTo(map)
      groups.push(layer)
      return { id: route.id, line, casing, markers, bounds: line.getBounds(), endpoints }
    })
    const primary = routeLayers.current[0]
    const startPoint = primary.endpoints[0]
    const start = addEndpoint(map, startPoint.point, 'A', plan.origin, [
      'Departure ' + formatDate(plan.departure),
      risks[startPoint.risk].label + ' risk at departure',
    ])
    const end = addEndpoint(map, primary.endpoints[1].point, 'B', plan.destination, plan.routes.map((route) => {
      const arrival = route.checkpoints.at(-1)
      return route.name + ' · ' + formatDate(arrival.eta) + ' · ' + risks[arrival.risk].label
    }))
    bounds.current = routeLayers.current.reduce((extent, route) => extent.extend(route.bounds), L.latLngBounds([]))
    fit()

    const canvas = L.DomUtil.create('canvas', 'heat-canvas', map.getPane('forecast'))
    const points = new Map()
    for (const route of plan.routes) {
      for (const checkpoint of route.checkpoints) {
        const key = checkpoint.point.map((value) => value.toFixed(2)).join(',')
        points.set(key, checkpoint)
      }
    }
    heatmap.current = createHeatmap(map, canvas, [...points.values()])

    return () => {
      heatmap.current.remove()
      heatmap.current = null
      for (const layer of [...groups, start, end]) layer.remove()
      routeLayers.current = []
      bounds.current = null
    }
  }, [plan, colors])

  useEffect(() => {
    for (const route of routeLayers.current) {
      const selected = route.id === activeId
      route.line.setStyle({ weight: selected ? 5 : 3, opacity: selected ? 1 : 0.76, dashArray: selected ? null : '5 5' })
      route.casing.setStyle({ weight: selected ? 8 : 5, opacity: selected ? 0.94 : 0.7 })
      for (const marker of route.markers) marker.setStyle({ radius: selected ? 5 : 3.75 })
      if (selected) {
        route.casing.bringToFront()
        route.line.bringToFront()
        for (const marker of route.markers) marker.bringToFront()
      }
    }
  }, [plan, activeId])

  useEffect(() => { heatmap.current?.update(hour, heatOn) }, [plan, hour, heatOn])

  return (
    <div className="map-viewport">
      <div ref={root} className="leaflet-map" aria-label="Interactive trip corridor map" />
      {basemapUnavailable && <div className="map-status" role="status">Map background unavailable</div>}
      <div className="map-tools">
        <Tooltip title="Fit all routes" placement="left"><IconButton aria-label="Fit all routes" size="small" onClick={fit}><CenterFocusStrongRounded fontSize="small" /></IconButton></Tooltip>
        <div>
          <Tooltip title="Zoom in" placement="left"><IconButton aria-label="Zoom in" size="small" onClick={() => mapRef.current?.zoomIn()}><AddRounded fontSize="small" /></IconButton></Tooltip>
          <Tooltip title="Zoom out" placement="left"><IconButton aria-label="Zoom out" size="small" onClick={() => mapRef.current?.zoomOut()}><RemoveRounded fontSize="small" /></IconButton></Tooltip>
        </div>
      </div>
      {plan && <div className="map-legend">{risks.map((risk) =>
        <span key={risk.id}><i style={{ background: risk.color }} />{risk.label}</span>,
      )}</div>}
    </div>
  )
}

export default function CorridorMap({ plan, activeId, colors, onSelect, hour, setHour }) {
  const [heatOn, setHeatOn] = useState(true)
  const forecastTime = plan && new Date(new Date(plan.departure).getTime() + hour * 3_600_000)
  const activeRoute = plan?.routes.find((route) => route.id === activeId)
  return (
    <Paper className="panel map-panel" component="section" aria-labelledby="map-heading" elevation={0}>
      <div className="map-heading panel-heading">
        <div className="map-title-row">
          <span className="section-icon"><MapOutlined fontSize="small" /></span>
          <div>
            <Typography id="map-heading" component="h2" variant="h3" className="panel-title">Trip corridor</Typography>
            <p>{activeRoute ? activeRoute.name + ' · ' + activeRoute.checkpoints.length + ' weather checkpoints' : 'Calculate routes to see live weather checkpoints'}</p>
          </div>
        </div>
        <label className="heat-toggle"><WbCloudyOutlined fontSize="small" /> Heatmap
          <Switch size="small" checked={heatOn} disabled={!plan}
            slotProps={{ input: { 'aria-label': 'Heatmap' } }}
            onChange={(event) => setHeatOn(event.target.checked)} />
        </label>
      </div>
      <RouteMap plan={plan} colors={colors} activeId={activeId} hour={hour} heatOn={heatOn} onSelect={onSelect} />
      <Box className="forecast">
        <div className="forecast-header">
          <span><ScheduleRounded fontSize="small" /> Forecast timeline</span>
          {forecastTime && <time dateTime={forecastTime.toISOString()}>{formatDate(forecastTime)}</time>}
        </div>
        <Slider size="small" aria-label="Forecast hours after departure" valueLabelDisplay="auto"
          valueLabelFormat={(value) => '+' + value + 'h'} getAriaValueText={(value) => value + ' hours after departure'}
          value={hour} onChange={(_, value) => setHour(value)} disabled={!plan || !heatOn}
          min={0} max={plan?.forecast_hours ?? 48} step={1}
          marks={[{ value: 0, label: 'Departure' }, { value: 12, label: '+12h' }, { value: 24, label: '+24h' },
            { value: 36, label: '+36h' }, { value: 48, label: '+48h' }]} />
        {plan && <a className="forecast-source" href="https://www.visualcrossing.com/">
          Powered by Visual Crossing Weather
        </a>}
      </Box>
    </Paper>
  )
}
