'use client'

import { useEffect } from 'react'

/** Trimite drumul paginii 404 la jurnal (fara cookie-uri, fara a bloca randarea). */
export default function NotFoundLogger() {
  useEffect(() => {
    try {
      const payload = JSON.stringify({ path: window.location.pathname, referer: document.referrer || null })
      const url = '/api/not-found-log/report'
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }))
      } else {
        void fetch(url, { method: 'POST', body: payload, keepalive: true, headers: { 'Content-Type': 'application/json' } })
      }
    } catch {
      // jurnalul 404 nu e critic
    }
  }, [])
  return null
}
