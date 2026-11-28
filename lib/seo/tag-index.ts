/**
 * Paginile /eticheta/* sunt subtiri (o lista de articole, putin text propriu) si unele perechi se suprapun:
 * raman accesibile pentru vizitatori si transmit link-urile (follow), dar nu se indexeaza si nu apar in sitemap.
 */
export const TAG_PAGE_ROBOTS = { index: false, follow: true } as const
