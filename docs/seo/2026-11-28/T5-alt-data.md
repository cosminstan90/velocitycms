# T5: alt text for images, data side

Date: 2026-11-28. Source: the local copy of the production DB (`velocitycms_prod` on :5433). The DB was only read.

## Summary

- **No image depends on a data fix to get an `alt`.** After T5, every image rendered on divet.ro gets a non-empty `alt` from code. The fallback chain is `Media.altText` → `Media.caption` → post/entity title (`pickAlt` in `lib/article-images.ts`).
- The `alt=""` images from the crawl (18 on the home page; 16 according to the owner) were a code problem, not a data problem. The home thumbnails in `FeaturedSection` / `LatestList` and the covers in `GroupTiles` had a hardcoded `alt=""`. They now use the post's alt. Local result after the fix: 0 `<img>` without alt on the home page and on 3 articles.
- No image is deliberately decorative (`alt=""`) on the divet pages. Decorative elements, such as the gradients over the photos and the author initials, are `<span aria-hidden="true">`, not `<img>`.
- **Data state:** all 167 `Media` rows have `altText = NULL` and `caption = NULL`. So today the rendered alt is always the post title, for example "Beagle - Rasă de câini: caracteristici, îngrijire și sănătate". It is correct, but it is an SEO title, not a description of the photo.
- **17 `Media` rows are orphans.** Neither a `featuredImageId` nor an `ogImageId` references them, and no content uses them. They are re-upload duplicates (chocolate, xylitol, grapes, Border Collie, etc.). They are not rendered anywhere, so their alt does not matter. They can be cleaned up from the media library later; the DB was not changed.
- Article bodies (`Post.contentHtml`) contain no `<img>` at the moment: 0 posts. The body transform (dimensions from `Media`, alt, lazy) is ready for when images are added.

## Optional: descriptive alts for breed fiches (66 images)

This is an improvement, not a fix. For the breed fiches, the photo shows exactly the breed in the title, so a short, descriptive alt beats the long title. The proposal: `Câine din rasa <Nume>` / `Pisică din rasa <Nume>`. It only fills alts that are NULL or empty, so manual alts are kept. For the other posts (wildlife, health), the title is a better alt than a guessed description, so we leave them as they are.

Preview (run it first; no writes):

```sql
SELECT m.id, p.status, p.slug,
  CASE
    WHEN p.title ~ ' - Rasă de câini' THEN 'Câine din rasa ' || split_part(p.title, ' - ', 1)
    WHEN p.title ~ ' - Rasă de pisici' THEN 'Pisică din rasa ' || regexp_replace(split_part(p.title, ' - ', 1), '^Pisica ', '')
  END AS proposed
FROM "Media" m JOIN "Post" p ON p."featuredImageId" = m.id
WHERE (m."altText" IS NULL OR btrim(m."altText") = '')
  AND (p.title ~ ' - Rasă de câini' OR p.title ~ ' - Rasă de pisici')
ORDER BY p.status, p.slug;
```

Apply (66 rows expected; run with `PGCLIENTENCODING=UTF8` so the diacritics are not corrupted on Windows):

```sql
BEGIN;
UPDATE "Media" m
SET "altText" = CASE
    WHEN p.title ~ ' - Rasă de câini' THEN 'Câine din rasa ' || split_part(p.title, ' - ', 1)
    ELSE 'Pisică din rasa ' || regexp_replace(split_part(p.title, ' - ', 1), '^Pisica ', '')
  END
FROM "Post" p
WHERE p."featuredImageId" = m.id
  AND (m."altText" IS NULL OR btrim(m."altText") = '')
  AND (p.title ~ ' - Rasă de câini' OR p.title ~ ' - Rasă de pisici');
-- check: SELECT count(*) FROM "Media" WHERE "altText" LIKE 'Câine din rasa %' OR "altText" LIKE 'Pisică din rasa %';
COMMIT;
```

Equivalent Prisma code, in a one-off script:

```ts
const rows = await prisma.post.findMany({
  where: { featuredImageId: { not: null }, OR: [{ title: { contains: ' - Rasă de câini' } }, { title: { contains: ' - Rasă de pisici' } }] },
  select: { title: true, featuredImageId: true },
})
for (const p of rows) {
  const name = p.title.split(' - ')[0]
  const altText = p.title.includes(' - Rasă de câini') ? `Câine din rasa ${name}` : `Pisică din rasa ${name.replace(/^Pisica /, '')}`
  await prisma.media.updateMany({ where: { id: p.featuredImageId!, OR: [{ altText: null }, { altText: '' }] }, data: { altText } })
}
```

After it runs: the home page data (`lib/home.ts`, `unstable_cache`) refreshes within 15 minutes (`revalidate: 900`) or immediately when the `POSTS_TAG` tag is revalidated.

### Proposed alt for each image

| Media.id | Post status | Post slug | Proposed alt |
|---|---|---|---|
| `cmwp7v34n00zcoljgg5q3t0rq` | DRAFT | akita-inu | Câine din rasa Akita Inu |
| `cmwp7z84d0127oljgfnkzn1ij` | DRAFT | boxer | Câine din rasa Boxer |
| `cmwn81s4w01bd47jghkv4i217` | DRAFT | ciobanesc-belgian-malinois | Câine din rasa Ciobănesc belgian Malinois |
| `cmwp7ultf00ytoljgdjelphec` | DRAFT | cocker-spaniel | Câine din rasa Cocker Spaniel |
| `cmwp7zrur012loljgzkvyxrds` | DRAFT | dalmatian | Câine din rasa Dalmatian |
| `cmwp7w2gu010eoljgx31eteuc` | DRAFT | mops | Câine din rasa Mops (Carlin) |
| `cmwn81yu401bo47jgxpub58i8` | DRAFT | pisica-sacra-a-birmaniei | Pisică din rasa sacră a Birmaniei (Birman) |
| `cmwp7ws5s0118oljg41vu3lij` | DRAFT | pisica-siberiana | Pisică din rasa siberiană |
| `cmwn81l5y01b047jgll9g2yz6` | DRAFT | yorkshire-terrier | Câine din rasa Yorkshire Terrier |
| `cmvjqlpdp001e6bjg8nwn48a2` | PUBLISHED | alabai | Câine din rasa Alabai |
| `cmvnyvqtg00ffznjgk12i7l81` | PUBLISHED | american-staffordshire-terrier | Câine din rasa American Staffordshire Terrier (Amstaff) |
| `cmvjndqw9005mxhjggh640td3` | PUBLISHED | beagle | Câine din rasa Beagle |
| `cmvfjhlss0021hrjgmtzhwfno` | PUBLISHED | bichon-frise-rasa-caini-caracteristici | Câine din rasa Bichon Frise |
| `cmvnyvyke00leznjgtgtszvq8` | PUBLISHED | bichon-maltez | Câine din rasa Bichon Maltez |
| `cmvjsaav400l26bjg3nqep9hu` | PUBLISHED | border-collie | Câine din rasa Border collie |
| `cmvnyvfkv007sznjg8nfmx778` | PUBLISHED | boston-terrier | Câine din rasa Boston Terrier |
| `cmvjndrbd005yxhjgvji3k32h` | PUBLISHED | british-shorthair | Pisică din rasa British Shorthair |
| `cmvjrx77s00c16bjgb0xcoq46` | PUBLISHED | bulldog-francez | Câine din rasa Bulldog francez |
| `cmwn80hq1019k47jga5mac1u1` | PUBLISHED | cane-corso | Câine din rasa Cane Corso |
| `cmvjs3puo00db6bjgqb0t64i1` | PUBLISHED | chartreux | Pisică din rasa Chartreux |
| `cmvnyvix6009zznjg9sr4uxnr` | PUBLISHED | chihuahua | Câine din rasa Chihuahua |
| `cmvjrqzij00af6bjgsc5si3si` | PUBLISHED | ciobanesc-anatolian | Câine din rasa Ciobănesc Anatolian |
| `cmvnyvx5w00kbznjgl0w0zk0y` | PUBLISHED | ciobanesc-australian | Câine din rasa Ciobănesc Australian |
| `cmvnyvhsg0094znjg1lpy5g2i` | PUBLISHED | ciobanesc-carpatin | Câine din rasa Ciobănesc Carpatin |
| `cmvjqvr1u002u6bjgkzx048ag` | PUBLISHED | ciobanesc-caucazian | Câine din rasa Ciobănesc Caucazian |
| `cmvnyvr8w00fwznjg17q6e30m` | PUBLISHED | ciobanesc-cehoslovac | Câine din rasa Ciobănesc Cehoslovac |
| `cmvnyvt1700haznjg72b8n3vg` | PUBLISHED | ciobanesc-de-berna | Câine din rasa Ciobănesc de Berna |
| `cmvjn6o130056xhjgndlvl6dd` | PUBLISHED | ciobanesc-german | Câine din rasa Ciobănesc German |
| `cmvnyvibd009kznjg3zg705by` | PUBLISHED | ciobanesc-mioritic | Câine din rasa Ciobănesc Mioritic |
| `cmvjrdq0g00746bjgo5877b9x` | PUBLISHED | ciobanesc-olandez | Câine din rasa Ciobănesc Olandez |
| `cmvjqvs6m003q6bjg9avau3kl` | PUBLISHED | copoi-ardelenesc | Câine din rasa Copoi ardelenesc |
| `cmvnyvoxb00e1znjgs2ya7mjx` | PUBLISHED | coton-de-tulear | Câine din rasa Coton de Tulear |
| `cmwn86txi01ct47jgibpuyej3` | PUBLISHED | doberman | Câine din rasa Doberman |
| `cmvjrkjk7008e6bjgwfqa9vds` | PUBLISHED | dog-de-bordeaux | Câine din rasa Dog de Bordeaux |
| `cmvfjhl9j001nhrjgwomouape` | PUBLISHED | golden-retriever-caracteristici-temperament | Câine din rasa Golden Retriever |
| `cmvnyvno000cxznjgx85av857` | PUBLISHED | husky-siberian | Câine din rasa Husky Siberian |
| `cmvjrkk15008u6bjgmv1glzo8` | PUBLISHED | khao-manee | Pisică din rasa Khao Manee |
| `cmvfjfdyu000ohrjgw63pprjd` | PUBLISHED | labrador-rasa-caini-caracteristici | Câine din rasa Labrador Retriever |
| `cmvjrdp2v00696bjgtku0s40g` | PUBLISHED | lagotto-romagnolo | Câine din rasa Lagotto Romagnolo |
| `cmvjndrr00069xhjgublsong5` | PUBLISHED | maine-coon | Pisică din rasa Maine Coon |
| `cmwlu6jb0002krgjgm4d4b6qe` | PUBLISHED | malamut-de-alaska | Câine din rasa Malamut de Alaska |
| `cmvjqlqbv00246bjgeqb9nzlr` | PUBLISHED | nebelung | Pisică din rasa Nebelung |
| `cmvjrx6du00be6bjgtb2jvak8` | PUBLISHED | pisica-abisiniana | Pisică din rasa abisiniană |
| `cmvnyvz1c00ltznjgce7kvcel` | PUBLISHED | pisica-angora-turceasca | Pisică din rasa Angora Turcească |
| `cmvnyvsk100gvznjgcvlmqarp` | PUBLISHED | pisica-bengaleza | Pisică din rasa Bengaleză |
| `cmvjrdqel007l6bjgcz3z8g8y` | PUBLISHED | pisica-bombay | Pisică din rasa bombay |
| `cmvjqvsoi00456bjgc9fpd70r` | PUBLISHED | pisica-burmeza | Pisică din rasa burmeză |
| `cmvnyvxo500krznjggd5kiqpp` | PUBLISHED | pisica-europeana | Pisică din rasa Europeană |
| `cmvnyvq9200f1znjgftf4c3z3` | PUBLISHED | pisica-norvegiana-de-padure | Pisică din rasa Norvegiană de Pădure |
| `cmvjs3ov600cr6bjg2mhlfqrt` | PUBLISHED | pisica-orientala | Pisică din rasa orientală |
| `cmvnyvgps008gznjgut6u6dz6` | PUBLISHED | pisica-persana | Pisică din rasa Persană |
| `cmvjrdpjj006q6bjg1w3pwa39` | PUBLISHED | pisica-savannah | Pisică din rasa savannah |
| `cmvnyvjft00afznjgx0jv5r19` | PUBLISHED | pisica-siameza | Pisică din rasa Siameză |
| `cmvnyvlk700bjznjgxy9dznpc` | PUBLISHED | pisica-sphynx | Pisică din rasa Sphynx |
| `cmvjrkkh000986bjgw0pxeoem` | PUBLISHED | pointer-englez | Câine din rasa Pointer englez |
| `cmvnyvdl6006cznjgrnxmojtk` | PUBLISHED | pomeranian | Câine din rasa Pomeranian |
| `cmvnyve6q006sznjgruhbivwg` | PUBLISHED | ragdoll | Pisică din rasa Ragdoll |
| `cmvnyvm1b00bxznjgkoi2vuc2` | PUBLISHED | rottweiler | Câine din rasa Rottweiler |
| `cmvnyvux400iqznjg9a95gws8` | PUBLISHED | russian-blue | Pisică din rasa Russian Blue |
| `cmwn803z8019347jgq6qf6d94` | PUBLISHED | samoyed | Câine din rasa Samoyed |
| `cmvnyvvv300jcznjghyujdyq7` | PUBLISHED | schnauzer-pitic | Câine din rasa Schnauzer Pitic |
| `cmvnyvuiu00ibznjg9zkxq8v3` | PUBLISHED | schnauzer-urias | Câine din rasa Schnauzer Uriaș |
| `cmvnyvo4p00deznjgseojesls` | PUBLISHED | scottish-fold | Pisică din rasa Scottish Fold |
| `cmvjrkixz007z6bjg0ejd7don` | PUBLISHED | setter-irlandez | Câine din rasa Setter irlandez |
| `cmwn817ob01af47jgu72brzp7` | PUBLISHED | shih-tzu | Câine din rasa Shih Tzu |
| `cmvjqvrkx00396bjg56m3b846` | PUBLISHED | vizsla | Câine din rasa Vizsla |
