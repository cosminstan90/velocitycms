import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { hasSiteAccess } from '@/lib/site-access'
import { applyRevalidation } from '@/lib/revalidate-content'

type Params = { params: Promise<{ id: string }> }

export async function DELETE(req: NextRequest, { params }: Params) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const tag = await prisma.tag.findUnique({ where: { id }, select: { id: true, siteId: true, slug: true } })
  if (!tag || !(await hasSiteAccess(session.user.id, tag.siteId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const detach = req.nextUrl.searchParams.get('detach') === 'true'

  const postCount = await prisma.postTag.count({ where: { tagId: id } })

  if (postCount > 0 && !detach) {
    return NextResponse.json(
      { error: `Tag is used on ${postCount} post(s). Pass ?detach=true to remove anyway.`, postCount },
      { status: 409 }
    )
  }

  // Detach from all posts first, then delete
  if (postCount > 0) {
    await prisma.postTag.deleteMany({ where: { tagId: id } })
  }

  await prisma.tag.delete({ where: { id } })
  // Pagina etichetei dispare, iar articolele care o afisau se regenereaza.
  applyRevalidation({ paths: [`/eticheta/${tag.slug}`], patterns: ['/[slug]/[subSlug]/[articleSlug]', '/[slug]/[subSlug]'] })
  return NextResponse.json({ success: true })
}
