import { describe, it, expect } from 'vitest'
import { toTeamMembers, buildTeamPersonNodes, appendToGraph, type TeamUserRow } from './team'

const row = (over: Partial<TeamUserRow> = {}): TeamUserRow => ({
  name: 'Ana Pop',
  slug: 'ana-pop',
  title: null,
  bio: null,
  photo: null,
  website: null,
  credentials: null,
  ...over,
})

describe('toTeamMembers', () => {
  it('nu inventeaza membri: fara randuri, lista e goala', () => {
    expect(toTeamMembers([])).toEqual([])
  })

  it('exclude utilizatorii fara nume sau fara slug public si contul colectiv al redactiei', () => {
    const out = toTeamMembers([
      row({ name: null }),
      row({ slug: null }),
      row({ name: '   ' }),
      row({ slug: 'redactia', name: 'Redacția DiVet' }),
    ])
    expect(out).toEqual([])
  })

  it('campurile goale devin null, iar site-ul e acceptat doar http(s)', () => {
    const [m] = toTeamMembers([row({ title: ' ', bio: '', website: 'javascript:alert(1)' })])
    expect(m).toEqual({
      name: 'Ana Pop',
      slug: 'ana-pop',
      role: null,
      credentials: null,
      bio: null,
      photo: null,
      website: null,
    })
    expect(toTeamMembers([row({ website: 'https://exemplu.ro' })])[0].website).toBe('https://exemplu.ro/')
  })

  it('pune intai membrii cu calificare, apoi alfabetic, fara duplicate', () => {
    const out = toTeamMembers([
      row({ name: 'Zoe', slug: 'zoe' }),
      row({ name: 'Bogdan', slug: 'bogdan' }),
      row({ name: 'Radu', slug: 'radu', credentials: 'Calificare' }),
      row({ name: 'Bogdan', slug: 'bogdan' }),
    ])
    expect(out.map((m) => m.slug)).toEqual(['radu', 'bogdan', 'zoe'])
  })
})

describe('buildTeamPersonNodes', () => {
  it('emite Person doar cu campurile completate', () => {
    const [node] = buildTeamPersonNodes(toTeamMembers([row()]), 'https://divet.ro/', 'DiVet')
    expect(node).toEqual({
      '@type': 'Person',
      '@id': 'https://divet.ro/autor/ana-pop/#person',
      name: 'Ana Pop',
      url: 'https://divet.ro/autor/ana-pop',
      worksFor: { '@type': 'Organization', name: 'DiVet', url: 'https://divet.ro' },
    })
  })

  it('include rol, calificare, bio, foto si site cand exista', () => {
    const [node] = buildTeamPersonNodes(
      toTeamMembers([
        row({
          title: 'Medic veterinar',
          credentials: 'Calificare X',
          bio: 'Bio.',
          photo: '/uploads/ana.jpg',
          website: 'https://exemplu.ro',
        }),
      ]),
      'https://divet.ro',
      'DiVet'
    )
    expect(node).toMatchObject({
      jobTitle: 'Medic veterinar',
      hasCredential: { '@type': 'EducationalOccupationalCredential', name: 'Calificare X' },
      description: 'Bio.',
      image: 'https://divet.ro/uploads/ana.jpg',
      sameAs: ['https://exemplu.ro/'],
    })
  })
})

describe('appendToGraph', () => {
  const schema = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }] }

  it('fara membri, schema ramane identica', () => {
    expect(appendToGraph(schema, [])).toBe(schema)
  })

  it('adauga nodurile la @graph', () => {
    const out = appendToGraph(schema, [{ '@type': 'Person', name: 'A' }])
    expect(out['@graph']).toEqual([{ '@type': 'WebPage' }, { '@type': 'Person', name: 'A' }])
  })
})
