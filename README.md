# FoldX — online store

Handcrafted leather bags, India (INR, GST). A React storefront + admin dashboard
and an Express + Prisma (MySQL) API.

```
frontend/   React app — storefront and admin (Vite, Tailwind). Built into static files served by nginx
backend/    Express API — orders, payments (Razorpay), emails (Gmail), delivery (Shiprocket), uploads
deploy/     HTTPS config used by docker compose
docs/       DEPLOYMENT.md (go-live guide), store policy drafts, logo
docker-compose.yml   runs the whole store on a server
PROJECT_STATUS.md    developer guide: what's built, how it works, what's left
```

## Run it on your computer

Needs Node 22+ and MySQL 8.

```bash
npm run install:all
cp frontend/.env.example frontend/.env
cp backend/.env.example backend/.env        # set DATABASE_URL and JWT_SECRET
cd backend && npx prisma migrate dev && npm run seed && cd ..   # demo data
npm run dev                                   # storefront http://localhost:5173, admin /admin/login
```

`npm run check` runs lint, the backend tests and a production build.

## Put it live

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. In short, on a server with Docker:

```bash
cp .env.example .env                  # your domain
cp backend/.env.example backend/.env  # production secrets
docker compose --profile https up -d --build
docker compose exec backend npm run setup -- --email you@yourdomain.in --name "Your Name"
```
