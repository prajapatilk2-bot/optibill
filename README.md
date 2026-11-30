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
| `ADMIN_USERNAME` | first login (created as SUPER_ADMIN) |
| `ADMIN_PASSWORD` | its password |
| `NEXT_PUBLIC_APP_URL` | the app's public address, e.g. `https://your-app.vercel.app` (no trailing slash) — used in tracking links. Set it **before** deploying (it is baked in at build time); if it's missing the current site address is used |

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

## Features

- **Users & roles** (Settings → Users): `SUPER_ADMIN` (everything), `MANAGER` (no users/settings), `STAFF` (billing,
  customers, prescriptions, order status; no expenses/reports/settings), `SUB_STORE_STAFF` (like staff, but only sees
  records of their own sub-store; new records are tagged automatically). Users are deactivated, never deleted.
  Roles are re-checked against the database on every request, so changes and deactivation apply immediately.
- **Sub-stores** (Settings → Sub-Stores). Super Admin / Manager see a *Branch* column on bills, customers and prescriptions.
- **Shop settings** (Settings → Shop): name, tagline, phone, address and logo — used in the sidebar, login page,
  PDF bills, WhatsApp messages and the customer tracking page.
- **Order tracking**: every bill gets an 8-character token. Staff set the order status on the bill page; customers see
  progress at the public page `/track/<token>` (no login; first name, items without prices, and status only).
  The link is included in the PDF and WhatsApp message.
- **Home delivery** (Settings → Delivery, optional): when an order is *Ready for Pickup* the customer can request delivery
  (distance × per-km rate, calculated on the server). The request stays *pending* until staff confirm it on the bill page,
  which moves the order to *Out for Delivery*.

- **Payments** (partial / split / due): a bill can have several payments (Cash + UPI …), a due amount and an optional
  due date. Status is automatic (PAID / PARTIAL / UNPAID). Later payments are added from the bill page
  ("Record Additional Payment"). The dashboard shows the total outstanding due; Reports break payments down by mode
  from the money actually received.
- **Billing form**: compact POS-style screen — Mobile | Name | Gender (typing a 10-digit mobile finds the saved customer and
  links the bill; otherwise name + mobile are saved as a new customer), an items table with an optional discount per
  item (% or ₹), a bill-level discount (type % or ₹ — the other follows), advance received (the first payment; *Full* =
  paid in full) and an optional prescription saved with the bill. Order of maths: item discounts → subtotal → bill
  discount → grand total. *Subtotal* is shown before discounts so the lines add up top-to-bottom.
- **One link**: every bill has one *Track & Download* link (`NEXT_PUBLIC_APP_URL/track/<token>`) used in the PDF, the
  receipt and the WhatsApp message. The public page shows progress, the prescription and a *Download Bill (PDF)* button
  (a wa.me link can't attach files). After saving, the app offers *Share on WhatsApp*, or use *Save & Share WhatsApp*.
- **Stock** (sidebar → *Stock*, Super Admin / Manager): optional per-category tracking, off by default. Saving a bill deducts
  what it sells from tracked categories (never below 0); the bill form shows hints/warnings but never blocks saving; the
  dashboard lists low stock; *Adjust Stock* sets an exact quantity with an optional reason (kept in a small log).
  Deleting a bill does not restore stock.
- **Printing**: *Print PDF* = A4 receipt (any printer). *Print Receipt* = compact 80 mm thermal receipt (`/receipt/<id>`,
  uses the normal browser print dialog; pick your thermal printer there). The page is sized to the receipt length at
  print time because `size: 80mm auto` is ignored by Chrome/Edge.

## Notes

- No product catalogue, suppliers or GST — item names/prices are typed per bill (stock tracking is optional, per category).
- All pages and `/api/*` routes (except login) are protected by `middleware.ts` (httpOnly JWT cookie, 7 days).
- Dates, "today" and bill numbers (`YYYYMMDD-XXXX`) use the shop timezone, default `Asia/Kolkata`
  (optional `NEXT_PUBLIC_APP_TIMEZONE`), because Vercel servers run in UTC.
- Bills keep a snapshot of customer name/mobile and category names, so history survives later edits/deletes.
- The seed never overwrites an existing login. Passwords can be reset by a Super Admin in Settings → Users.
- The bill page has a **Share on WhatsApp** button (free `wa.me` link, no API). It pre-fills the customer's number when the bill has one; 10-digit numbers get the `91` country code (change with optional `NEXT_PUBLIC_DEFAULT_COUNTRY_CODE`).
- Extra API beyond the spec: `GET /api/reports?from=&to=`.
- PDFs are generated in the browser (`lib/pdf.ts`). jsPDF's built-in fonts have no ₹ glyph, so a small subset of DejaVu Sans is embedded (`lib/pdfFont.ts`) and the PDF shows ₹ like the rest of the app.
