import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { hasSiteAccess } from '@/lib/site-access'
import { revalidatePosts } from '@/lib/revalidate-content'

type Params = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: Params) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const post = await prisma.post.findUnique({
    where: { id },
    select: { id: true, siteId: true, slug: true, categoryId: true, category: { select: { slug: true, parentId: true, parent: { select: { slug: true } } } } },
  })
  if (!post || !(await hasSiteAccess(session.user.id, post.siteId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const updated = await prisma.post.update({
    where: { id },
    data: { status: 'DRAFT', publishedAt: null },
    select: { id: true, slug: true, status: true, publishedAt: true },
  })

  revalidatePosts([post])

  return NextResponse.json({ post: updated })
}
