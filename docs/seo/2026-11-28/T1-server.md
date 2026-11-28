# T1 — server changes for static/ISR rendering (divet.ro)

Branch `fix/seo-t1-cache`. The code side (ISR pages, revalidation, cache headers, image limits) is in the commits on
this branch. This file lists the **server** steps the orchestrator applies after deploying it. Nothing here was
changed on the server; everything below was read over SSH on 2026-11-28 (read-only).

## 1. What the server shows (2026-11-28, read-only investigation)

| Signal | Value |
|---|---|
| pm2 `velocitycms` | fork, 1 instance, `max_memory_restart: 600M`, 90 restarts, idle RSS ≈ 250 MB, heap 71/76 MB |
| Memory restarts in `/root/.pm2/pm2.log` | 66 lines `exceeds --max-memory-restart` (1–6 per day since 11-09); last three: 11-26 19:20 (634 MB), 11-27 13:57 (702 MB), **11-28 08:27 (672 MB, during the crawl)**. The other restarts are deploys (SIGINT). |
| Kernel OOM | none (`dmesg`/`journalctl -k` clean) |
| RAM | 7.9 GB total, ~4.9 GB available, 1.5 GB of 3 GB swap in use (7 pm2 apps on the box) |
| nginx 502 | only in the seconds of a pm2 restart: 27/Nov 13:57 (12×), 28/Nov 08:27 (11×); mostly `/_next/image?url=https://divet.ro/media/...` and `/opengraph-image` |
| pm2 error log at the same time | `upstream image response failed for https://divet.ro/media/uploads/... 502` — the image optimizer fetches its source through the public URL (nginx → Node again), so a restart also fails all in-flight image optimizations |
| nginx 429 | 495 / 494 / 732 / 1200 per day (11-24…11-27); bursts from single IPs (207.175.81.69, 34.34.44.74, 195.178.110.x scrapers, and the 11-28 crawl with Googlebot UA from 86.127.124.50: 48×) hitting `vcms_general` (200 r/min, burst 100) |
| `/api/internal/*` share of access.log | **48–56 % of all lines** (5.5–7.7 k/day): every HTML request made 2 HTTP calls (site-lookup + redirect-lookup) from proxy.ts to `https://divet.ro/api/internal/...`, i.e. through nginx and TLS back into the same Node process |
| Prefetch | page views fan out into many `?_rsc=` requests (Link prefetch), each a full dynamic render before this branch |

Conclusion: the 502s are pm2 memory restarts. RSS grows from sharp/libvips work (native memory, outside the V8 heap;
default concurrency = all 4 cores, up to 3840 px variants) on top of uncached SSR of every page and every RSC
prefetch. The code side removes most of the render work (ISR), caps image variants at 1920 px, runs 2 sharp jobs at a
time, keeps optimized images 30 days, and sends the proxy's internal lookups over loopback with an in-process cache.

## 2. nginx

Current live files: `/etc/nginx/sites-enabled/divet.ro.conf`, `/etc/nginx/conf.d/divet-cache.conf`,
`/etc/nginx/conf.d/velocitycms-rate-limits.conf` (shared zones `vcms_*`, leave them for the other vhosts).

### 2a. New file `/etc/nginx/conf.d/divet-rate-limits.conf`

```nginx
# divet.ro only: 20 r/s per IP with a burst of 50 (no User-Agent exemption; verified bots stay under this).
limit_req_zone $binary_remote_addr zone=divet_general:10m rate=20r/s;
```

### 2b. `/etc/nginx/conf.d/divet-cache.conf` (replace the whole file)

```diff
-# Microcache pentru HTML public divet.ro (60 s). Vezi docs/seo/2026-11-03-ghidulvet/F0-pasi-pe-server.md
-proxy_cache_path /var/cache/nginx/divet levels=1:2 keys_zone=divet:20m max_size=500m inactive=10m use_temp_path=off;
+# Microcache pentru HTML public divet.ro (10 min + stale). Vezi docs/seo/2026-11-28/T1-server.md
+# inactive=7d: intrarile expirate raman pe disc ca nginx sa le poata servi "stale" cat timp Node reporneste.
+proxy_cache_path /var/cache/nginx/divet levels=1:2 keys_zone=divet:20m max_size=500m inactive=7d use_temp_path=off;
+# Imagini optimizate de Next (/_next/image): 30 de zile, cheie cu formatul negociat (avif/webp/original).
+proxy_cache_path /var/cache/nginx/divet-img levels=1:2 keys_zone=divet_img:10m max_size=2g inactive=30d use_temp_path=off;
+
+map $http_accept $divet_img_format {
+    default        "";
+    ~*image/avif   avif;
+    ~*image/webp   webp;
+}

 map $request_uri $divet_skip_uri {
     default 0;
     ~^/(admin|api|login|auth|cautare|_next/data) 1;
 }
 map $http_cookie $divet_skip_cookie {
     default 0;
     ~*(authjs|next-auth|session) 1;
 }
```

```bash
mkdir -p /var/cache/nginx/divet-img   # nginx runs as root here (user root; /var/cache/nginx/divet is root:root); nginx 1.28.0
```

### 2c. `/etc/nginx/sites-enabled/divet.ro.conf` (main `server` block)

```diff
   location @reverse_proxy {
     proxy_pass http://127.0.0.1:3002;
@@
-    # Microcache HTML public: 60 s; admin/API/login/cautare si sesiunile nu se cacheaza.
+    # Microcache HTML public: 10 min (o publicare apare in <= 10 min), apoi servit "stale" cat se reimprospateaza
+    # in fundal; admin/API/login/cautare si sesiunile nu se cacheaza.
     proxy_cache divet;
     proxy_cache_key "$scheme$host$request_uri";
-    proxy_cache_valid 200 301 308 60s;
-    proxy_cache_valid 404 10s;
-    proxy_cache_use_stale error timeout updating http_500 http_502 http_503;
+    proxy_cache_valid 200 301 308 10m;
+    proxy_cache_valid 404 1m;
+    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
     proxy_cache_background_update on;
     proxy_cache_lock on;
+    proxy_cache_lock_timeout 10s;
     proxy_ignore_headers Cache-Control Expires;
@@
   location /_next/image {
+    limit_req zone=divet_general burst=50 nodelay;
+    limit_req_status 429;
     proxy_pass http://127.0.0.1:3002;
-    add_header Cache-Control "public, max-age=86400";
+    proxy_http_version 1.1;
+    proxy_set_header Host $host;
+    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
+    proxy_set_header X-Forwarded-Proto $scheme;
+    proxy_set_header X-Forwarded-Host $host;
+    proxy_cache divet_img;
+    proxy_cache_key "$host$request_uri|$divet_img_format";
+    proxy_cache_valid 200 30d;
+    proxy_cache_valid 400 404 1m;
+    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
+    proxy_cache_background_update on;
+    proxy_cache_lock on;
+    # Vary: Accept ar imparti cache-ul pe fiecare sir Accept; formatul e deja in cheie. Vary ramane in raspuns.
+    proxy_ignore_headers Cache-Control Expires Vary Set-Cookie;
+    proxy_hide_header Cache-Control;
+    add_header Cache-Control "public, max-age=2592000" always;
+    add_header X-Cache-Status $upstream_cache_status always;
   }
@@
   location / {
-    limit_req zone=vcms_general burst=100 nodelay;
+    limit_req zone=divet_general burst=50 nodelay;
     limit_req_status 429;
     try_files $uri @reverse_proxy;
   }
```

Notes:
- HTML from Node now carries `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` (200) or
  `public, max-age=0, s-maxage=300` (404). nginx keeps ignoring it (`proxy_ignore_headers`) and uses its own 10 min,
  so a publish (which revalidates the Next ISR cache immediately) is visible through nginx within ≤ 10 min.
  If an editor needs it instantly: `find /var/cache/nginx/divet -type f -delete` (safe, it is only a cache).
- `/api/internal/` keeps its own location without a limit; after this deploy the proxy calls it over
  `http://127.0.0.1:3002` (loopback), so those ~50 % of access.log lines disappear.
- `/media/` (image sources) stays as is; the optimizer still fetches `https://divet.ro/media/...` because the article
  HTML uses absolute upload URLs (T5 can make them relative).

Apply and check:

```bash
nginx -t && systemctl reload nginx
curl -sI https://divet.ro/caini/rase/doberman | grep -iE 'cache-control|x-cache-status'   # 2nd call: HIT
curl -sI -H 'Accept: image/avif' 'https://divet.ro/_next/image?url=%2Ffavicon.ico&w=640&q=75' | grep -i x-cache-status
```

Rollback: restore the three files from `/root/backup-t1/` (copy them there before editing) and reload.

## 3. pm2 (do not commit; the server has a local ecosystem.config.js)

Proposed values for `/home/divet.ro/htdocs/app/ecosystem.config.js`:

```js
    node_args: '--max-old-space-size=512',
    max_memory_restart: '900M',
    kill_timeout: 10000,
```

Reasoning:
- `max-old-space-size=512`: the V8 heap stays small (71 MB used at idle); capping it makes V8 collect garbage before
  RSS approaches the pm2 limit instead of growing lazily. 512 MB is still 7× the observed heap.
- `max_memory_restart: 900M`: pm2 measures RSS, which includes libvips/sharp native buffers (not in the V8 heap).
  The 630–700 MB peaks were image bursts; with ISR, 1920 px max variants, `imgOptConcurrency: 2` and the nginx image
  cache those peaks drop, and 900 MB leaves headroom so a burst no longer means a restart and a 502 window. The box
  has ~4.9 GB available, so +300 MB for this app is affordable.
- `kill_timeout: 10000`: the log shows `failed to kill - retrying` then SIGKILL after 5 s on restarts; 10 s lets
  in-flight requests finish.
- Optional later: the build is `output: 'standalone'` but pm2 runs `next start` (warning in every error log). Running
  `node .next/standalone/server.js` (after copying `.next/static` and `public/` into `.next/standalone`) uses less
  memory; it needs the deploy script adjusted, so it is not part of T1.

Check after `pm2 reload velocitycms --update-env`: `pm2 describe velocitycms` (restarts stop growing), and
`grep -c 'max-memory-restart value' /root/.pm2/pm2.log` stays flat for a week.

## 4. Cloudflare (owner step)

The apex `divet.ro` is not proxied by Cloudflare today. When the owner enables it:
1. DNS: `divet.ro` and `www` → proxied (orange cloud); SSL mode Full (strict).
2. Cache rule for HTML: hostname `divet.ro`, path not starting with `/admin`, `/api`, `/login`, `/cautare`,
   `/_next/data`, no `authjs`/`next-auth` cookie → Eligible for cache, **Edge TTL 10 min (override origin)**,
   Browser TTL: respect origin. Do not let CF use the origin `s-maxage=86400`, otherwise a publish shows at the
   edge only after a day (or after a manual purge).
3. Status-code TTL: 404 → 1 min, 5xx → no-store.
4. With Cloudflare in front, switch the nginx `access_log` to the existing `cloudflare` log format and set
   `real_ip_header CF-Connecting-IP` + `set_real_ip_from` the Cloudflare ranges, so `limit_req` keys on the visitor
   and not on a Cloudflare edge IP.
