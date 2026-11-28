// Build T4 apply payloads: node t4/build.cjs [slug...]
// Reads t4/in/<slug>.json + t4/out/<slug>.json, writes t4/apply/<slug>.json
// { id, slug, expectUpdatedAt, contentHtml, contentJson, fields:{key:value} } and t4/apply/REPORT.md
const fs = require('fs'), path = require('path');
const D = __dirname;
const R = /Sursa folosit|Nu am g[ăa]sit|nu cifrez|nu o cifrez|sursele consultate|sursele verificate|Nu pot confirma|nu le detaliez|în sursa folosită|după sursele/i;
const dec = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const htmlText = h => dec(h.replace(/<[^>]+>/g, ''));

// ---------- HTML: map visible text to html offsets ----------
function htmlSegments(html) {
  // returns [{hs, he, text}] for text runs between tags, with decoded text and per-char html offsets
  const segs = []; const re = /<[^>]*>/g; let last = 0, m;
  const push = (a, b) => { if (b > a) segs.push({ hs: a, he: b, raw: html.slice(a, b) }); };
  while ((m = re.exec(html))) { push(last, m.index); last = re.lastIndex; }
  push(last, html.length);
  for (const s of segs) {
    // decode with offset map
    const map = []; let t = ''; const raw = s.raw; let i = 0;
    while (i < raw.length) {
      if (raw[i] === '&') { const mm = raw.slice(i).match(/^&(#\d+|#x[0-9a-f]+|[a-z]+);/i); if (mm) { t += dec(mm[0]); map.push(i); i += mm[0].length; continue; } }
      t += raw[i]; map.push(i); i++;
    }
    map.push(raw.length); s.text = t; s.map = map;
  }
  return segs;
}
function replaceInHtml(html, oldT, newH) {
  let count = 0, crossing = 0;
  // external links: same shape as the existing ones in the articles
  newH = newH.replace(/<a href="(https?:\/\/(?!divet\.ro)[^"]+)"\s*>/g, '<a href="$1" rel="noopener" target="_blank">');
  for (const variant of [oldT, oldT.replace(/ /g, ' ')]) {
    for (;;) {
      const segs = htmlSegments(html);
      let done = false;
      for (const s of segs) {
        const norm = s.text;
        let k = norm.indexOf(variant);
        if (k < 0) continue;
        let a = s.hs + s.map[k], b = s.hs + s.map[k + variant.length];
        let rep = newH;
        if (newH === '') { // drop one adjacent space
          if (html[a - 1] === ' ') a--; else if (html[b] === ' ') b++;
        }
        html = html.slice(0, a) + rep + html.slice(b); count++; done = true; break;
      }
      if (!done) break;
    }
  }
  if (!count && htmlText(html).includes(oldT)) crossing++;
  return { html, count, crossing };
}

// ---------- JSON ----------
function inlineFromHtml(h, baseMarks) {
  // supports text, <a href>, <strong>/<b>, <em>/<i>
  const out = []; const stack = []; const re = /<(\/?)(a|strong|b|em|i)([^>]*)>|([^<]+)/gi; let m;
  while ((m = re.exec(h))) {
    if (m[4] !== undefined) {
      const marks = [...(baseMarks || []).filter(x => x.type !== 'link' || !stack.some(s => s.type === 'link')), ...stack];
      const node = { type: 'text', text: dec(m[4]) }; if (marks.length) node.marks = marks.map(x => JSON.parse(JSON.stringify(x)));
      out.push(node); continue;
    }
    const tag = m[2].toLowerCase(); const type = tag === 'a' ? 'link' : (tag === 'strong' || tag === 'b') ? 'bold' : 'italic';
    if (m[1]) { const idx = stack.map(s => s.type).lastIndexOf(type); if (idx >= 0) stack.splice(idx, 1); }
    else if (type === 'link') { const href = (m[3].match(/href="([^"]+)"/) || [])[1]; const mk = { type: 'link', attrs: { href: dec(href || '') } }; if (/^https?:/.test(href || '') && !/divet\.ro/.test(href)) mk.attrs.target = '_blank'; stack.push(mk); }
    else stack.push({ type });
  }
  return out.filter(n => n.text !== '');
}
function replaceInInline(content, oldT, newH) {
  // content: array of inline nodes; returns {content,count,crossing}
  let count = 0, crossing = 0;
  for (const variant of [oldT, oldT.replace(/ /g, ' ')]) {
    for (let guard = 0; guard < 20; guard++) {
      let hit = false;
      for (let i = 0; i < content.length; i++) {
        const n = content[i]; if (n.type !== 'text') continue;
        const k = n.text.indexOf(variant); if (k < 0) continue;
        let pre = n.text.slice(0, k), post = n.text.slice(k + variant.length);
        if (newH === '') { if (pre.endsWith(' ')) pre = pre.slice(0, -1); else if (post.startsWith(' ')) post = post.slice(1); }
        const mk = t => { const x = { type: 'text', text: t }; if (n.marks) x.marks = JSON.parse(JSON.stringify(n.marks)); return x; };
        const mid = inlineFromHtml(newH, n.marks);
        const repl = [...(pre ? [mk(pre)] : []), ...mid, ...(post ? [mk(post)] : [])];
        content = [...content.slice(0, i), ...repl, ...content.slice(i + 1)]; count++; hit = true; break;
      }
      if (!hit) break;
    }
  }
  const joined = content.filter(n => n.type === 'text').map(n => n.text).join('');
  if (!count && joined.includes(oldT)) crossing++;
  return { content, count, crossing };
}
function walkJson(node, oldT, newH, stats) {
  if (Array.isArray(node)) return node.map(n => walkJson(n, oldT, newH, stats));
  if (!node || typeof node !== 'object') return node;
  const n = { ...node };
  if (n.attrs) n.attrs = walkAttrs(n.attrs, oldT, newH, stats);
  if (Array.isArray(n.content)) {
    if (n.content.some(c => c.type === 'text')) {
      const r = replaceInInline(n.content, oldT, newH); n.content = r.content; stats.json += r.count; stats.crossing += r.crossing;
    }
    n.content = n.content.map(c => c.type === 'text' ? c : walkJson(c, oldT, newH, stats));
  }
  return n;
}
function walkAttrs(v, oldT, newH, stats) {
  if (typeof v === 'string') {
    const newT = htmlText(newH);
    let s = v, c = 0;
    for (const variant of [oldT, oldT.replace(/ /g, ' ')]) {
      while (s.includes(variant)) {
        const k = s.indexOf(variant); let pre = s.slice(0, k), post = s.slice(k + variant.length);
        if (newT === '') { if (pre.endsWith(' ')) pre = pre.slice(0, -1); else if (post.startsWith(' ')) post = post.slice(1); }
        s = pre + newT + post; c++;
      }
    }
    stats.attr += c; return s;
  }
  if (Array.isArray(v)) return v.map(x => walkAttrs(x, oldT, newH, stats));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walkAttrs(x, oldT, newH, stats); return o; }
  return v;
}
function jsonText(n) { // all visible strings of the doc
  if (Array.isArray(n)) return n.map(jsonText).join(' ');
  if (!n || typeof n !== 'object') return typeof n === 'string' ? n : '';
  let t = n.type === 'text' ? n.text : '';
  if (n.attrs) t += ' ' + Object.entries(n.attrs).filter(([k]) => !/href|src|class|id|level|target/.test(k)).map(([, v]) => jsonText(v)).join(' ');
  if (n.content) t += " " + jsonText(n.content);
  if (!n.type) t += " " + Object.values(n).map(jsonText).join(" ");
  return t;
}

// ---------- main ----------
fs.mkdirSync(path.join(D, 'apply'), { recursive: true });
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(path.join(D, 'out')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
const report = []; let fail = 0;
for (const slug of slugs) {
  const inp = JSON.parse(fs.readFileSync(path.join(D, 'in', slug + '.json'), 'utf8'));
  const out = JSON.parse(fs.readFileSync(path.join(D, 'out', slug + '.json'), 'utf8'));
  let html = inp.contentHtml, json = inp.contentJson; const problems = []; const lines = [];
  for (const e of out.edits || []) {
    const h = replaceInHtml(html, e.old, e.new); html = h.html;
    const st = { json: 0, attr: 0, crossing: 0 }; json = walkJson(json, e.old, e.new, st);
    if (h.crossing || st.crossing) problems.push(`crosses inline tags: ${e.old}`);
    if (!h.count && !st.json && !st.attr) problems.push(`not found anywhere: ${e.old}`);
    lines.push(`- html×${h.count} json×${st.json} faq/attr×${st.attr}: „${e.old}” → „${htmlText(e.new)}”`);
  }
  const fields = {};
  for (const e of out.fieldEdits || []) {
    const cur = fields[e.field] ?? (inp.fields || {})[e.field] ?? '';
    if (!cur.includes(e.old)) problems.push(`field ${e.field}: old not found`); else fields[e.field] = cur.split(e.old).join(e.new).replace(/ {2,}/g, ' ').trim();
    lines.push(`- field ${e.field}: „${e.old}” → „${e.new}”`);
  }
  for (const f of out.fieldSet || []) { fields[f.field] = f.value; lines.push(`- set field ${f.field} = „${f.value}” (${f.source})`); }
  const allFields = { ...(inp.fields || {}), ...fields };
  const leftText = htmlText(html) + ' ' + jsonText(json) + ' ' + JSON.stringify(allFields);
  const left = leftText.match(new RegExp('[^.]{0,60}(' + R.source + ')[^.]{0,60}', 'gi'));
  if (left) problems.push('STILL MATCHES: ' + [...new Set(left)].join(' | '));
  if (/<a [^>]*href="(?!https?:\/\/|\/)/.test(html)) problems.push('suspicious href');
  if (problems.length) fail++;
  report.push(`## ${slug} (${inp.status}) ${problems.length ? '❌' : '✅'}\n${lines.join('\n')}${problems.length ? '\n' + problems.map(p => '  ⚠ ' + p).join('\n') : ''}\n`);
  fs.writeFileSync(path.join(D, 'apply', slug + '.json'), JSON.stringify({ id: inp.id, slug, expectUpdatedAt: inp.updatedAt, contentHtml: html, contentJson: json, fields }, null, 1));
}
fs.writeFileSync(path.join(D, 'apply', 'REPORT.md'), report.join('\n'));
console.log(report.join('\n'));
console.log(`${slugs.length} posts, ${fail} with problems`);
process.exit(fail ? 1 : 0);
