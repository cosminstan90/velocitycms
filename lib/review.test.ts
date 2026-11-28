import { describe, it, expect } from 'vitest'
import { reviewInfo, reviewerSchemaNode, DEFAULT_REVIEWER_ROLE, type Reviewer } from './review'

const vet: Reviewer = { name: 'Dr. Test', slug: 'dr-test', title: null, credentials: null }
const resolve = (p: string) => `https://divet.ro${p}`

describe('reviewInfo', () => {
  it('fara recenzent sau fara data: nimic', () => {
    expect(reviewInfo(null, '2026-11-01')).toBeNull()
    expect(reviewInfo(undefined, undefined)).toBeNull()
    expect(reviewInfo(vet, null)).toBeNull()
    expect(reviewInfo({ ...vet, name: '  ' }, '2026-11-01')).toBeNull()
    expect(reviewInfo(vet, 'nu-e-data')).toBeNull()
  })

  it('cu recenzent si data: „Revizuit de: [nume], medic veterinar"', () => {
    const info = reviewInfo(vet, '2026-11-01T00:00:00.000Z')!
    expect(info).toEqual({
      name: 'Dr. Test',
      role: DEFAULT_REVIEWER_ROLE,
      credentials: null,
      profilePath: '/autor/dr-test',
      reviewedAt: new Date('2026-11-01T00:00:00.000Z'),
    })
    expect(`Revizuit de: ${info.name}, ${info.role}`).toBe('Revizuit de: Dr. Test, medic veterinar')
  })

  it('foloseste titlul si calificarea din profil cand exista', () => {
    const info = reviewInfo({ ...vet, title: 'Medic veterinar primar', credentials: 'Calificare X' }, '2026-11-01')!
    expect(info.role).toBe('Medic veterinar primar')
    expect(info.credentials).toBe('Calificare X')
  })
})

describe('reviewerSchemaNode', () => {
  it('null cand revizuirea lipseste', () => {
    expect(reviewerSchemaNode(null, resolve)).toBeNull()
  })

  it('Person cu name, jobTitle, url si calificare', () => {
    const node = reviewerSchemaNode(reviewInfo({ ...vet, credentials: 'Calificare X' }, '2026-11-01'), resolve)
    expect(node).toEqual({
      '@type': 'Person',
      '@id': 'https://divet.ro/autor/dr-test/#person',
      name: 'Dr. Test',
      url: 'https://divet.ro/autor/dr-test',
      jobTitle: 'Medic veterinar',
      hasCredential: { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: 'Calificare X' },
    })
  })

  it('fara slug public: fara url/@id, dar cu nume si rol', () => {
    const node = reviewerSchemaNode(reviewInfo({ ...vet, slug: null }, '2026-11-01'), resolve)
    expect(node).toEqual({ '@type': 'Person', name: 'Dr. Test', jobTitle: 'Medic veterinar' })
  })
})
