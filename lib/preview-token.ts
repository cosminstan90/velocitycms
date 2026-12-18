/**
 * Link de previzualizare pentru drafturi: /previzualizare/<postId>?exp=<unix>&sig=<hmac>.
 * Semnatura (HMAC-SHA256 peste `<postId>.<exp>`) se verifica fara baza de date; linkul expira.
 * Secretul e AUTH_SECRET (acelasi cu sesiunile). Fara secret nu se emite si nu se accepta niciun link.
 */
import { createHmac, timingSafeEqual } from 'crypto'

export const PREVIEW_PATH = '/previzualizare'
export const PREVIEW_TTL_SECONDS = 7 * 24 * 3600

function secret(): string | null {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || null
}

function sign(postId: string, exp: number, key: string): string {
  return createHmac('sha256', key).update(`${postId}.${exp}`).digest('hex')
}

/** Calea (cu query) a linkului de previzualizare, sau null daca nu exista secret. */
export function buildPreviewPath(postId: string, nowMs: number = Date.now()): string | null {
  const key = secret()
  if (!key) return null
  const exp = Math.floor(nowMs / 1000) + PREVIEW_TTL_SECONDS
  return `${PREVIEW_PATH}/${postId}?exp=${exp}&sig=${sign(postId, exp, key)}`
}

export function verifyPreview(postId: string, exp: string | undefined, sig: string | undefined, nowMs: number = Date.now()): boolean {
  const key = secret()
  if (!key || !exp || !sig || !/^\d{1,12}$/.test(exp) || !/^[0-9a-f]{64}$/.test(sig)) return false
  const expNum = Number(exp)
  if (expNum * 1000 < nowMs) return false
  const expected = Buffer.from(sign(postId, expNum, key), 'hex')
  const given = Buffer.from(sig, 'hex')
  return expected.length === given.length && timingSafeEqual(expected, given)
}
