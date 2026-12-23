export const risks = [
  { id: 'low', label: 'Low', color: '#4e9b78', text: '#246044', tint: '#eaf5ed' },
  { id: 'moderate', label: 'Moderate', color: '#ddb34f', text: '#725315', tint: '#fbf2d9' },
  { id: 'high', label: 'High', color: '#df8a48', text: '#8a441e', tint: '#fcefe2' },
  { id: 'severe', label: 'Severe', color: '#d15655', text: '#9a3436', tint: '#fbe8e8' },
  { id: 'no_travel', label: 'No Travel', color: '#8d4979', text: '#773964', tint: '#f4e9f2' },
]

export const routeColors = (plan) => {
  let alternate = 0
  return Object.fromEntries(plan.routes.map(({ id }) => [
    id,
    id === plan.recommendation.route_id ? '#157253' : ['#525fa1', '#a96332', '#78708c'][alternate++],
  ]))
}

const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
})
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
export const formatDate = (value) => dateTime.format(new Date(value))
export const formatMiles = (value) => number.format(value)
export const formatDuration = (seconds) => {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  return hours ? hours + 'h ' + (minutes % 60) + 'm' : minutes + 'm'
}

export function localDateTime(value) {
  const date = new Date(value)
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return shifted.toISOString().slice(0, 16)
}
