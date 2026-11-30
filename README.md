# Optibill — Optical Shop Billing

Billing, customers, prescriptions, expenses and reports for a single optical shop.
Built with **Next.js 14 (App Router)**, **Prisma + PostgreSQL**, **Tailwind CSS**, **jsPDF** and a JWT cookie login.
Designed to run free on **Vercel + Neon**.

## Deploy on Vercel + Neon

Environment variables to set in Vercel:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** connection string (host contains `-pooler`) |
| `DIRECT_URL` | Neon **direct** connection string (no `-pooler`) |
| `JWT_SECRET` | a long random string |
| `ADMIN_USERNAME` | login username |
| `ADMIN_PASSWORD` | login password |

Every deploy runs `prisma generate`, `prisma migrate deploy`, `next build` and then the (safe to repeat)
seed, which creates the 6 default categories and the login if they don't exist yet (`vercel.json`).

## Run locally

```bash
npm install
cp .env.example .env     # fill in a Postgres URL (a free Neon database works), JWT_SECRET, admin login
npx prisma migrate deploy
npm run db:seed
npm run dev              # http://localhost:3000
```

## Notes

- One shop login only; no roles, inventory, stock, suppliers or GST — item names/prices are typed per bill.
- All pages and `/api/*` routes (except login) are protected by `middleware.ts` (httpOnly JWT cookie, 7 days).
- Dates, "today" and bill numbers (`YYYYMMDD-XXXX`) use the shop timezone, default `Asia/Kolkata`
  (optional `NEXT_PUBLIC_APP_TIMEZONE`), because Vercel servers run in UTC.
- Bills keep a snapshot of customer name/mobile and category names, so history survives later edits/deletes.
- The seed never overwrites an existing login. To change the password later, update the `User` row (or delete it and redeploy).
- The bill page has a **Share on WhatsApp** button (free `wa.me` link, no API). It pre-fills the customer's number when the bill has one; 10-digit numbers get the `91` country code (change with optional `NEXT_PUBLIC_DEFAULT_COUNTRY_CODE`).
- Extra API beyond the spec: `GET /api/reports?from=&to=`.
- PDF receipts are generated in the browser (`lib/pdf.ts`); jsPDF's built-in font has no ₹ glyph, so the PDF prints `Rs.`.
