# T4 — rescriere editorială (aplicată în producție pe 2026-11-28)

Frazele despre procesul de documentare („Sursa folosită…”, „Nu am găsit…”, „nu cifrez”, „sursele consultate…”, „Nu pot confirma”)
au fost înlocuite cu cifre din surse autoritare (FCI/AKC, GCCF/CFA/FIFe/VCA, McMillan et al. 2024, Teng et al. 2024, IUCN, NOAA,
ADW, Merck, Monarch Watch etc.) sau cu formulări editoriale la persoana a III-a, fără cifre inventate.

- Domeniu: 37 de articole (35 publicate, 2 drafturi), nu doar cele 24 din plan: grepul de acceptare le găsea pe toate.
- `out/<slug>.json`: editările (old → new), câmpurile modificate (`tldr`, `greutate`, `speranta_viata`) și sursele deschise.
- `faq/`: a doua trecere, 7 răspunsuri FAQ (stocate în `faqBlock.attrs.items` din contentJson).
- `REPORT.md`, `REPORT-faq.md`: ce s-a înlocuit, de câte ori, în contentHtml / contentJson / FAQ.
- `build.cjs` construiește payloadurile; `apply-server.cjs` le aplică pe server (backup, verificare updatedAt, o tranzacție pe articol).
- Backupuri pe server: `/root/backup-f0/t4-posts-before-2026-11-28.json`, `/root/backup-f0/t4-faq-before-2026-11-28.json`.
- `updatedAt` (deci `dateModified`) s-a schimbat doar pe cele 37 de articole modificate.

Criteriu: `Sursa folosită|Nu am găsit|nu cifrez|sursele consultate|Nu pot confirma` în Post.contentHtml, Post.contentJson și FieldValue → 0 rezultate.
