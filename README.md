# Optibill — Optical Shop Billing

Simple billing, customer, prescription, expense and reporting app for a single optical shop.
Built with **Next.js 14 (App Router)**, **Prisma + SQLite**, **Tailwind CSS**, **jsPDF** and a JWT cookie login.

## Setup

```bash
npm install
cp .env.example .env        # then edit JWT_SECRET / ADMIN_PASSWORD
npx prisma migrate deploy   # creates prisma/dev.db
npm run db:seed             # 6 default categories + the admin login
npm run dev                 # http://localhost:3000
```

Default login (from `.env`): `admin` / `admin123` — **change it before using for real.**

Production: `npm run build && npm start`.
Set `TZ` (e.g. `Asia/Kolkata`) so "today", bill numbers (`YYYYMMDD-XXXX`) and times use the shop's timezone.

## Notes

- One shop login only; no roles, inventory, stock, suppliers or GST — item names/prices are typed per bill.
- All pages and `/api/*` routes (except login) are protected by `middleware.ts` (httpOnly JWT cookie, 7 days).
- Bills store a snapshot of customer name/mobile and category names, so history stays intact when a customer or category is edited/deleted.
- Extra API beyond the spec: `GET /api/reports?from=&to=` (aggregates for the Reports page).
- PDF receipts are generated in the browser (`lib/pdf.ts`); jsPDF's built-in font has no ₹ glyph, so the PDF prints `Rs.`.
- Backup = copy `prisma/dev.db`.
