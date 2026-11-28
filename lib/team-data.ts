import { prisma } from '@/lib/prisma'
import { toTeamMembers, type TeamMember } from '@/lib/team'

/**
 * Membrii echipei unui site: utilizatori cu nume si slug public care au scris sau au revizuit macar un articol
 * publicat pe site, plus cei cu calificare declarata si acces la site (ex. un medic veterinar adaugat inainte de
 * prima revizuire). Regulile de afisare sunt in lib/team.ts.
 */
export async function getTeamMembers(siteId: string): Promise<TeamMember[]> {
  const rows = await prisma.user.findMany({
    where: {
      slug: { not: null },
      name: { not: null },
      OR: [
        { posts: { some: { siteId, status: 'PUBLISHED' } } },
        { reviewedPosts: { some: { siteId, status: 'PUBLISHED' } } },
        { credentials: { not: null }, siteAccess: { some: { siteId } } },
      ],
    },
    select: { name: true, slug: true, title: true, bio: true, photo: true, website: true, credentials: true },
  })
  return toTeamMembers(rows)
}
