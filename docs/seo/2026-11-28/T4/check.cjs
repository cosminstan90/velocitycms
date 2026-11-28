// Usage: node t4/check.cjs <slug> [...]  (run from the scratchpad dir or anywhere)
const fs=require('fs'),path=require('path');const D=__dirname;
const dec=s=>s.replace(/&nbsp;/g,'\u00a0').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&#x27;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n));
const txt=h=>dec(h.replace(/<[^>]+>/g,''));
const R=/Sursa folosit|Nu am g[ăa]sit|nu cifrez|nu o cifrez|sursele consultate|sursele verificate|Nu pot confirma|nu le detaliez|în sursa folosită|după sursele/gi;
let bad=0;
for(const slug of process.argv.slice(2)){
  const inp=JSON.parse(fs.readFileSync(path.join(D,'in',slug+'.json'),'utf8'));
  const out=JSON.parse(fs.readFileSync(path.join(D,'out',slug+'.json'),'utf8'));
  let t=txt(inp.contentHtml);const tn=t.replace(/\u00a0/g,' ');
  for(const e of out.edits||[]){const ok=t.includes(e.old)||tn.includes(e.old);if(!ok){bad++;console.log(`${slug}: NOT FOUND old: ${e.old}`)}
    t=t.split(e.old).join(txt(e.new));}
  const f={...(inp.fields||{})};
  for(const e of out.fieldEdits||[]){if(!(f[e.field]||'').includes(e.old)){bad++;console.log(`${slug}: field ${e.field} NOT FOUND: ${e.old}`)}else f[e.field]=f[e.field].split(e.old).join(e.new)}
  const left=[...(t+' '+JSON.stringify(f)).matchAll(R)].map(m=>(t+' '+JSON.stringify(f)).slice(Math.max(0,m.index-60),m.index+80));
  if(left.length){bad++;console.log(`${slug}: STILL MATCHES:\n  `+left.join('\n  '))}
  else console.log(`${slug}: OK (${(out.edits||[]).length} edits, ${(out.fieldEdits||[]).length} field edits)`);
}
process.exit(bad?1:0);
