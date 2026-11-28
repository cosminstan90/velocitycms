import { NextRequest, NextResponse } from 'next/server'
import { revalidateCategories } from '@/lib/revalidate-content'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { hasSiteAccess } from '@/lib/site-access'
import { slugify } from '@/lib/slugify'
import { isReservedRootSlug } from '@/lib/listings'

type Params = { params: Promise<{ id: string }> }

export async function PUT(req: NextRequest, { params }: Params) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await req.json()
  const { name, description, metaTitle, metaDesc, parentId } = body

  const category = await prisma.category.findUnique({ where: { id } })
  if (!category || !(await hasSiteAccess(session.user.id, category.siteId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let slug = category.slug
  if (body.slug) slug = slugify(body.slug)
  else if (name && name !== category.name) slug = slugify(name)

  // Check slug uniqueness among siblings (excluding self) when slug or parent changes
  const targetParentId = (parentId !== undefined ? parentId : category.parentId) || null
  const parentChanged = targetParentId !== (category.parentId ?? null)

  if (parentId && targetParentId) {
    const parent = await prisma.category.findUnique({ where: { id: targetParentId }, select: { id: true, siteId: true } })
    if (!parent || parent.siteId !== category.siteId) return NextResponse.json({ error: 'Invalid parent' }, { status: 400 })
  }

  if (!targetParentId && isReservedRootSlug(slug)) {
    return NextResponse.json({ error: `Slug-ul "${slug}" este rezervat` }, { status: 400 })
  }

  if (slug !== category.slug || parentChanged) {
    const conflict = await prisma.category.findFirst({
      where: { siteId: category.siteId, slug, parentId: targetParentId, id: { not: id } },
    })
    if (conflict) return NextResponse.json({ error: 'Slug already exists in this category level' }, { status: 409 })
  }

  const updated = await prisma.category.update({
    where: { id },
    data: {
      ...(name !== undefined && { name }),
      slug,
      ...(description !== undefined && { description }),
      ...(metaTitle !== undefined && { metaTitle }),
      ...(metaDesc !== undefined && { metaDesc }),
      ...(parentId !== undefined && { parentId: parentId || null }),
    },
  })

  // Meniul si numaratorile apar pe toate paginile; se invalideaza si drumul vechi (slug/parinte schimbat).
  const parentSlugOf = async (pid: string | null) =>
    pid ? ((await prisma.category.findUnique({ where: { id: pid }, select: { slug: true } }))?.slug ?? null) : null
  const [oldParentSlug, newParentSlug] = await Promise.all([parentSlugOf(category.parentId), parentSlugOf(updated.parentId)])
  revalidateCategories([
    { slug: category.slug, parent: oldParentSlug ? { slug: oldParentSlug } : null },
    { slug: updated.slug, parent: newParentSlug ? { slug: newParentSlug } : null },
  ])

  return NextResponse.json({ category: updated })
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params

  const category = await prisma.category.findUnique({ where: { id }, select: { id: true, siteId: true } })
  if (!category || !(await hasSiteAccess(session.user.id, category.siteId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const postCount = await prisma.post.count({ where: { categoryId: id } })
  if (postCount > 0) {
    return NextResponse.json(
      { error: `Cannot delete: ${postCount} post(s) assigned to this category`, postCount },
      { status: 409 }
    )
  }

  const childCount = await prisma.category.count({ where: { parentId: id } })
  if (childCount > 0) {
    return NextResponse.json(
      { error: `Cannot delete: ${childCount} subcategorie(s) under this category`, childCount },
      { status: 409 }
    )
  }

  await prisma.category.delete({ where: { id } })

  revalidateCategories([])

  return NextResponse.json({ success: true })
}
