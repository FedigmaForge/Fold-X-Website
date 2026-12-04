# Putting FoldX live

This guide takes the store from this folder to a live site with HTTPS. It
assumes a Linux server (e.g. AWS Lightsail/EC2, DigitalOcean, Hostinger VPS)
with at least 2 GB RAM and **Docker** installed (Docker Engine with Compose
v2.20 or newer: `docker compose version`).

How it runs:

```
visitor ──HTTPS──▶ caddy (certificates) ──▶ frontend (nginx: the React app)
                                                  │  /api, /uploads, /sitemap.xml
                                                  ▼
                                          backend (Express API) ──▶ MySQL (AWS RDS, or the bundled "db")
```

Uploaded product images and videos live in the `foldx_uploads` Docker volume.

---

## 1. Before you start

Have these ready:

| What | Where it goes |
|---|---|
| Domain (e.g. `foldx.co.in`) with an **A record** for `www` (and the bare domain) pointing at the server's IP | DNS at your registrar |
| MySQL 8 database — **AWS RDS** (recommended: automatic backups), or use the bundled one (step 2, option B) | `DATABASE_URL` |
| Razorpay **live** Key ID + Secret | `backend/.env`, and the Key ID in `.env` |
| Gmail **App Password** for the store's Gmail (Google account → Security → 2-Step Verification → App passwords) | `SMTP_PASS` |
| Shiprocket **API user** email + password (Shiprocket → Settings → API) | `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` |

## 2. Copy the project and fill in the settings

Copy this whole folder to the server (git clone, or `scp`/`rsync`), **without**
`node_modules` and without your local `.env` files. Then in the project folder:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
```

**`.env`** (docker compose):

```ini
DOMAIN=www.foldx.co.in, foldx.co.in   # both get certificates; list the main one first
VITE_RAZORPAY_KEY_ID=rzp_live_xxxxxxxx
VITE_GA_ID=                           # optional, G-XXXXXXX
```

**`backend/.env`** — the important lines:

```ini
NODE_ENV=production
DATABASE_URL="mysql://foldx:PASSWORD@your-db.xxxx.ap-south-1.rds.amazonaws.com:3306/foldx"
JWT_SECRET="…"            # node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
PORT=4000                 # keep 4000 — nginx expects it
PUBLIC_URL=https://www.foldx.co.in
SITE_URL=https://www.foldx.co.in
CORS_ORIGIN="https://www.foldx.co.in,https://foldx.co.in"
OWNER_EMAIL=you@yourdomain.in
RAZORPAY_KEY_ID=rzp_live_xxxxxxxx
RAZORPAY_KEY_SECRET=…
SMTP_PASS=…               # Gmail App Password
SHIPROCKET_EMAIL=…
SHIPROCKET_PASSWORD=…
SHIPROCKET_WEBHOOK_TOKEN=…  # any long random string
```

`JWT_SECRET` must stay the same forever: it also encrypts two-step-login
secrets and signs unsubscribe links. Keep a copy somewhere safe.

The server **refuses to start** in production without a proper `JWT_SECRET`,
`DATABASE_URL` and `CORS_ORIGIN`, and it never takes payments in test mode.

### Option B: MySQL on the same server (instead of RDS)

Add to `.env`:

```ini
MYSQL_PASSWORD=…        # long random
MYSQL_ROOT_PASSWORD=…   # long random, different
```

and in `backend/.env`: `DATABASE_URL="mysql://foldx:<MYSQL_PASSWORD>@db:3306/foldx"`.
Then add `--profile local-db` to every `docker compose` command below. You are
then responsible for backups (step 6).

## 3. Start it

```bash
docker compose --profile https up -d --build
docker compose logs -f backend        # wait for "FoldX backend listening", then Ctrl+C
```

On start the backend applies any new database migrations by itself
(`prisma migrate deploy`: it only adds, never deletes data). Caddy fetches the
HTTPS certificate on the first visit, which can take up to a minute.

Already have your own HTTPS proxy/load balancer? Leave out `--profile https`
and point it at port `7001` (change with `HTTP_PORT` in `.env`).

## 4. First-time setup (once)

Creates your Super Admin login, the store settings, the bag categories and
the policy pages as drafts. **No demo products, orders or customers.**

```bash
docker compose exec backend npm run setup -- --email you@yourdomain.in --name "Your Name"
```

It prints a one-time password. Then at `https://www.foldx.co.in/admin/login`:

1. **My account:** change the password, turn on two-step login.
2. **Settings:** store address, GSTIN and state, support email/phone, delivery fees, COD, Shiprocket pickup location and pincode, and switch on Shiprocket.
3. **Pages:** fill in the Grievance Officer's name and dates, get the policies reviewed, then **publish** Shipping, Returns, Privacy and Terms (and About/FAQ).
4. **Products:** add your products (with photos, videos, variants and stock).
5. **Storefront:** banners and homepage sections.
6. **Staff:** invite your team with their own logins.
7. **Shiprocket → Settings → API → Webhooks:** URL `https://www.foldx.co.in/api/webhooks/courier-status`, token = your `SHIPROCKET_WEBHOOK_TOKEN`.
8. **Razorpay dashboard → Website details:** add your domain.

Also edit `frontend/public/robots.txt` so the sitemap line uses your domain,
and, once HTTPS works, uncomment the `Strict-Transport-Security` line in
`frontend/nginx.conf`. Both need a rebuild (step 5).

**Final check:** place a real order for a small amount, pay online, confirm the
emails arrive, book the courier from the order page, then refund it.

## 5. Updating the site later

Copy the new code over (or `git pull`), then:

```bash
docker compose --profile https up -d --build
```

Data, uploads and certificates are kept in Docker volumes; database
migrations are applied automatically.

## 6. Backups

- **RDS:** turn on automated backups (7+ days) in the AWS console.
- **Bundled MySQL:** run nightly, e.g. from cron:
  ```bash
  docker compose exec -T db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction foldx' | gzip > /backups/foldx-$(date +%F).sql.gz
  ```
- **Uploaded images and videos** (every setup):
  ```bash
  docker run --rm -v foldx_foldx_uploads:/data -v /backups:/out alpine tar czf /out/uploads-$(date +%F).tgz -C /data .
  ```

Copy backups off the server (e.g. to S3) and test a restore once.

## 7. Handy commands

| Task | Command |
|---|---|
| See what's running | `docker compose ps` |
| API logs | `docker compose logs -f backend` |
| Restart the API | `docker compose restart backend` |
| Stop everything | `docker compose --profile https down` (data is kept) |
| Open the database browser | run `npx prisma studio` in `backend/` on your computer with the live `DATABASE_URL`, carefully |

## Running more than one backend

Automatic abandoned-cart emails are sent by the backend every 10 minutes. If
you ever run several copies, set `CART_REMINDERS=off` on all but one. Uploads
must then live on shared storage too.

## Without Docker

Possible, but you set up each part yourself:

1. **Backend:** Node 22. In `backend/`, run `npm ci`, `npx prisma generate`, `npx prisma migrate deploy` and `npm run setup -- --email …`, then keep `node src/server.js` running with pm2 or systemd.
2. **Frontend:** in `frontend/`, run `npm ci`, then `npm run build` with `VITE_API_URL` empty. Serve `frontend/dist/` with nginx using `frontend/nginx.conf`, changing `backend:4000` to `127.0.0.1:4000`.
3. **HTTPS:** certbot or Caddy.
