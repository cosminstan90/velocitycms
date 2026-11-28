/**
 * POST /api/not-found-log/report — public: pagina 404 isi raporteaza drumul (sendBeacon).
 * Inainte, not-found.tsx scria direct in jurnal citind headers(), ceea ce facea toate rutele dinamice.
 * @eslint data-isolation: siteId vine din domeniul cererii
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSiteIdFromHostname } from '@/lib/site'
import { parseNotFoundReport } from '@/lib/not-found-report'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  let body: unknown = null
  try {
    body = JSON.parse(await req.text())
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  const report = parseNotFoundReport(body)
  if (!report) return new NextResponse(null, { status: 400 })

  const first = (v: string | null) => v?.split(',')[0]?.trim() || null
  const host = first(req.headers.get('x-forwarded-host')) ?? first(req.headers.get('host')) ?? ''
  try {
    const siteId = host ? await getSiteIdFromHostname(host) : null
    if (!siteId) return new NextResponse(null, { status: 204 })
    const now = new Date()
    await prisma.notFoundLog.upsert({
      where: { siteId_path: { siteId, path: report.path } },
      update: { hits: { increment: 1 }, lastSeen: now },
      create: { siteId, path: report.path, referer: report.referer, hits: 1, firstSeen: now, lastSeen: now },
    })
  } catch {
    // Jurnalul 404 nu e critic.
  }
  return new NextResponse(null, { status: 204 })
}
