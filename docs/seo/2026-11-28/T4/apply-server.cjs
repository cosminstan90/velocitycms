// Runs ON THE SERVER: cd /home/divet.ro/htdocs/app && node --env-file=.env /root/t4/apply-server.cjs /root/t4/apply [--dry]
// Backs up current rows, then updates contentHtml/contentJson/updatedAt (+ FieldValue) per post in one transaction each.
// Skips a post whose updatedAt changed since the dump (someone edited it meanwhile).
const fs = require('fs'), path = require('path');
const { Client } = require(process.env.PG_MODULE || '/home/divet.ro/htdocs/app/node_modules/pg');
const BACKUP_DIR = process.env.BACKUP_DIR || '/root/backup-f0';
const dir = process.argv[2]; const dry = process.argv.includes('--dry');
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL.replace(/\?.*$/, '') });
  await c.connect();
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const backup = [];
  for (const f of files) {
    const a = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const { rows } = await c.query('select id, slug, "siteId", "updatedAt", "contentHtml", "contentJson" from "Post" where id=$1', [a.id]);
    const fv = await c.query('select v.id, d."fieldKey", v.value from "FieldValue" v join "FieldDefinition" d on d.id=v."fieldDefinitionId" where v."postId"=$1', [a.id]);
    backup.push({ post: rows[0], fields: fv.rows });
  }
  const bfile = `${BACKUP_DIR}/t4-posts-before-${new Date().toISOString().slice(0, 10)}.json`;
  if (!dry) fs.writeFileSync(bfile, JSON.stringify(backup));
  console.log(`backup: ${dry ? '(dry, not written)' : bfile} (${backup.length} posts)`);
  let ok = 0, skip = 0;
  for (const f of files) {
    const a = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const cur = backup.find(b => b.post && b.post.id === a.id);
    if (!cur) { console.log(`SKIP ${a.slug}: not found`); skip++; continue; }
    if (new Date(cur.post.updatedAt).getTime() !== new Date(a.expectUpdatedAt).getTime()) { console.log(`SKIP ${a.slug}: updatedAt changed (${cur.post.updatedAt.toISOString?.() || cur.post.updatedAt} vs ${a.expectUpdatedAt})`); skip++; continue; }
    if (dry) { console.log(`DRY ${a.slug}: would update content (+${Object.keys(a.fields).length} fields)`); ok++; continue; }
    try {
      await c.query('begin');
      await c.query(`update "Post" set "contentHtml"=$2, "contentJson"=$3::jsonb, "updatedAt"=(now() at time zone 'utc') where id=$1`, [a.id, a.contentHtml, JSON.stringify(a.contentJson)]);
      for (const [key, value] of Object.entries(a.fields)) {
        const d = await c.query('select id from "FieldDefinition" where "siteId"=$1 and "fieldKey"=$2 and "postType"=\'POST\' limit 1', [cur.post.siteId, key]);
        if (!d.rows[0]) throw new Error(`no FieldDefinition ${key}`);
        await c.query(`insert into "FieldValue"(id,"postId","fieldDefinitionId",value,"createdAt","updatedAt") values ('t4'||substr(md5(random()::text),1,22),$1,$2,$3,(now() at time zone 'utc'),(now() at time zone 'utc'))
                       on conflict ("postId","fieldDefinitionId") do update set value=excluded.value, "updatedAt"=(now() at time zone 'utc')`, [a.id, d.rows[0].id, value]);
      }
      await c.query('commit'); console.log(`OK ${a.slug}`); ok++;
    } catch (e) { await c.query('rollback'); console.log(`FAIL ${a.slug}: ${e.message}`); skip++; }
  }
  console.log(`done: ${ok} ok, ${skip} skipped/failed`);
  await c.end();
})().catch(e => { console.error(e); process.exit(1); });
