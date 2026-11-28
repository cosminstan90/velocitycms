# T4 — rescriere editorială (divet.ro), brief comun

Site: divet.ro, enciclopedie de animale în limba română. Articolele sunt în DB-ul de producție; aici ai câte o copie JSON per articol în `t4/in/<slug>.json` (câmpuri: slug, status, title, cat, parentcat, contentHtml, contentJson (Tiptap), fields (câmpuri structurate: cheie → valoare), excerpt, directAnswer, metaDescription).

## Problema
Textele conțin fraze despre procesul de documentare, la persoana I sau despre „sursa folosită”, de ex.:
- „Sursa folosită nu indică greutatea, deci nu o cifrez.”
- „Nu am găsit un studiu de longevitate dedicat rasei.”
- „…dar sursele consultate nu le explică.”
Sunt semnal tipic de text generat needitat, iar cititorului îi lipsesc exact datele căutate.

## Ce faci pentru fiecare articol primit
1. Găsește TOATE frazele de proces din contentHtml ȘI din `fields` (în special `tldr`). Regex minim (case-insensitive):
   `Sursa folosit|Nu am g[ăa]sit|nu cifrez|nu o cifrez|sursele consultate|sursele verificate|Nu pot confirma|nu le detaliez|în sursa folosită|după sursele`
   Caută și variante apropiate (persoana I despre documentare: „am verificat”, „n-am găsit”, „nu detaliez” etc.).
2. Pentru fiecare frază, cercetează cifra lipsă din surse autoritare și citează-o:
   - rase pisici: standardele TICA / CFA / FIFe / GCCF (pagini oficiale de rasă), Cornell Feline Health Center, VCA, International Cat Care;
   - rase câini: standardul FCI (PDF-ul oficial al rasei, cu numărul standardului), AKC, UK Kennel Club, studii de longevitate (ex. O'Neill et al. 2013/2024 VetCompass UK, Teng et al. 2024 Sci Rep);
   - specii: IUCN Red List, NOAA Fisheries, Animal Diversity Web (ADW), Smithsonian, publicații științifice, ANPM / Ministerul Mediului / INCDS pentru România;
   - boli/toxice: Merck Veterinary Manual, ASPCA APCC, VCA, WSAVA, Cornell, articole peer-reviewed.
   Deschide efectiv sursa (WebSearch / WebFetch — încarcă-le cu ToolSearch dacă sunt amânate). Nu cita din memorie.
3. Rescrie fraza editorial, la persoana a III-a, cu cifra și sursa. Exemplu:
   „Standardul FCI nu fixează o greutate; adulții cântăresc de regulă între 4 și 7 kg (TICA).”
   Unde nu există cifră oficială și nu găsești o sursă solidă: formulează FĂRĂ cifră și FĂRĂ referire la „sursa folosită” / „sursele consultate”, ori elimină fraza dacă nu mai aduce nimic. Ex.: „Nu există studii de longevitate dedicate rasei; medicul veterinar poate estima riscurile pe baza istoricului liniei.” e acceptabil doar dacă e adevărat; preferă o cifră din sursă.
4. NU inventa cifre. Orice cifră nouă trebuie să aibă sursa deschisă de tine, notată în `sources`.
5. Citarea în text: fie numele sursei în paranteză („(TICA)”, „(standardul FCI nr. 286)”), fie un link `<a href="URL">…</a>` spre pagina oficială. Max 1 link extern nou per frază. Fără alte tag-uri decât `<a>`, `<strong>`, `<em>`.
6. Stil: română corectă cu diacritice (ș, ț cu virgulă), ton de enciclopedie, propoziții scurte, fără „noi/eu”. Păstrează sensul restului paragrafului.
7. Dacă articolul are în `fields` o valoare care contrazice cifra nouă (ex. `speranta_viata`, `greutate`, `greutate_max_kg`), propune și actualizarea câmpului (cu sursă).

## Ce livrezi: câte un fișier `t4/out/<slug>.json`
```json
{
  "slug": "pisica-sphynx",
  "edits": [
    {
      "old": "Sursa folosită nu dă greutatea, deci nu o cifrez.",
      "new": "Adulții cântăresc de regulă între 3,5 și 7 kg (<a href=\"https://www.tica.org/...\">TICA</a>).",
      "where": "contentHtml"
    }
  ],
  "fieldEdits": [
    { "field": "tldr", "old": "fragment exact din valoarea curentă", "new": "înlocuire" }
  ],
  "fieldSet": [
    { "field": "speranta_viata", "value": "12–14 ani", "source": "URL" }
  ],
  "sources": [ { "url": "https://...", "title": "…", "used_for": "greutate" } ],
  "notes": "ce n-ai găsit și cum ai formulat"
}
```
Reguli stricte pentru `old`:
- e text simplu EXACT, copiat caracter cu caracter din textul vizibil al articolului (fără tag-uri HTML, entitățile decodate: „&nbsp;” → spațiu normal dacă așa apare în text? NU: copiază exact cum apare textul după decodarea entităților; dacă ai dubii, ia un fragment mai scurt fără caractere speciale);
- de preferință o propoziție întreagă sau un fragment unic în articol; dacă fraza apare de 2 ori (ex. în corp și în FAQ), fă 2 edits identice sau notează în `notes` — scriptul înlocuiește TOATE aparițiile;
- `new` poate fi șir gol ("") dacă propoziția se elimină complet.
- Nu atinge text care nu are legătură cu problema. Fără rescrieri generale de articol.

La final, rulează: `node t4/check.cjs <slug>` dacă există (verifică că fiecare `old` se găsește); altfel verifică singur că fiecare `old` apare literal în textul vizibil al articolului.

Nu scrie nimic în producție și nu modifica repo-ul. Scrii doar în `t4/out/`.
Raportul final (scurt): pentru fiecare slug, câte fraze, ce cifre ai adăugat și din ce sursă, ce a rămas fără cifră.
