/**
 * Cache in memorie cu expirare, pentru proxy.ts: fiecare cerere HTML facea doua apeluri HTTP
 * interne (site-lookup + redirect-lookup) prin nginx, adica ~50% din traficul din access.log.
 * Marimea e limitata: la depasire se elimina cea mai veche intrare (ordinea de inserare a Map).
 */
export class TtlCache<V> {
  private store = new Map<string, { value: V; expires: number }>()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const hit = this.store.get(key)
    if (!hit) return undefined
    if (hit.expires <= this.now()) {
      this.store.delete(key)
      return undefined
    }
    return hit.value
  }

  set(key: string, value: V, ttlMs: number = this.ttlMs): void {
    this.store.delete(key)
    this.store.set(key, { value, expires: this.now() + ttlMs })
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value
      if (oldest === undefined) break
      this.store.delete(oldest)
    }
  }

  get size(): number {
    return this.store.size
  }
}
