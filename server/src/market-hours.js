// When each market is open. One place, used by the header dots, the asset
// page and the sample Bluum. Public holidays are not handled.
//
// Nigeria and US hours come from the Bluum documentation. Nairobi's are not
// documented there: 09:30 to 15:00 is our working assumption and must be
// confirmed before launch.

const HOURS = {
  NG: { zone: 'Africa/Lagos', open: [10, 0], close: [14, 20] },
  US: { zone: 'America/New_York', open: [9, 30], close: [16, 0] },
  KE: { zone: 'Africa/Nairobi', open: [9, 30], close: [15, 0] },
}

export function isMarketOpen(country, now = new Date()) {
  const h = HOURS[String(country || '').toUpperCase()]
  if (!h) return true
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: h.zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  return minutes >= h.open[0] * 60 + h.open[1] && minutes < h.close[0] * 60 + h.close[1]
}
