/**
 * Ruleaza o singura data la pornirea serverului (next start / standalone server.js).
 * Ajusteaza Cache-Control-ul raspunsurilor ISR in functie de status: vezi lib/cache-control-policy.ts.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { installCacheControlPolicy } = await import('./lib/cache-control-install')
  installCacheControlPolicy()
}
