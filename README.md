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
| `SMTP_HOST` | mail server, e.g. `smtp.gmail.com` (for password-reset emails) |
| `SMTP_PORT` | e.g. `587` |
| `SMTP_USER` | the mail account, e.g. your Gmail address |
| `SMTP_PASS` | the mail account's password — for Gmail an **app password**, not the normal one |
| `SMTP_FROM` | sender shown on the email, e.g. `Vision Eye Plus <yourshop@gmail.com>` |
| `ADMIN_EMAIL` | *(optional)* email for the first login, so "Forgot password?" works for it from day one |
| `NEXT_PUBLIC_APP_URL` | the app's public address, e.g. `https://your-app.vercel.app` (no trailing slash) — used in tracking links. Set it **before** deploying (it is baked in at build time); if it's missing the current site address is used |
| `WHATSAPP_SERVER_URL`, `WHATSAPP_API_KEY` | your WhatsApp server (see `whatsapp-bridge/`) and its `MASTER_API_KEY` (`MASTER_API_KEY` works as the key too). **Environment variables only**: shops never type them in the app |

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
  customers, prescriptions, order status; no expenses/reports/settings). Users can be disabled or removed by the owner.
  Roles are re-checked against the database on every request, so changes and deactivation apply immediately.
- **Passwords & email**: *Forgot password?* on the login page emails a single-use link (valid 1 hour; only its hash is stored). Email goes
  through Resend (`RESEND_API_KEY`, `EMAIL_FROM`), else SMTP, else just the server log. New accounts (and a password an admin sets for someone) are
  **temporary**: the first login goes to `/change-password`, and nothing else works until a new one is chosen. The owner can email a reset link to a
  manager (Settings → Users → *Reset Password*), everyone changes their own password in Settings → *Account* (or *Change password* in the sidebar),
  and the vendor can email a client's owner a reset link (Admin → Clients → *Reset Password*). When a client deployment goes live, its owner gets a
  welcome email with the app address, login and a temporary password. Sign in with your username or email.
- **One shop per deployment**: one client = one deployment = one shop. There are no branches / sub-stores. The shop owner's **License Key** (unique per deployment, the proof of purchase) is shown read-only in Settings → Shop.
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
  **Master panel (vendor deployment):** the master has no shop, so its Dashboard shows only the number of live client deployments,
  the deployment statuses and failed deployments (`/api/admin/overview`; `/api/dashboard` refuses the master). *All Customers*
  (`/admin/customers`, below Clients) reads every LIVE client's `GET <deploymentUrl>/api/master/customers` in parallel (header
  `X-Master-Key` = that client's licence key; 403 otherwise; one request a minute per caller IP, kept in memory so best effort on
  serverless) and merges the rows with `clientName`; a row opens that customer's last 3 bills from
  `/api/master/customers/{id}/bills`. Only id, name, phone, email (always null: customers have no email), city (taken from the
  address), gender, dob, totals, bill count, last bill date and joined date leave a shop; no prescriptions, bill items or notes.
  Client addresses must be https (set `MASTER_ALLOW_HTTP_CLIENTS=1` only for local testing).
  **Security (audit pass):** login: 5 failed attempts per IP per 15 min -> 429 + Retry-After; 3 failures in a row on a login name
  -> next answers wait 2 / 4 / 8 s; 10 failures in an hour lock that account for 30 min (`User.lockedUntil`, an existing session is
  refused at once); every event goes to `SecurityLog` (LOGIN_SUCCESS / LOGIN_FAIL / ACCOUNT_LOCKED / PASSWORD_CHANGED /
  PASSWORD_RESET / PERMISSION_DENIED / SUSPICIOUS_REQUEST; 90 days, purged by the daily cron; the master's *Security Logs* page merges
  its own and every live shop's via `/api/master/security-logs`). Password change / reset raises `User.tokenVersion` (old JWTs die);
  the JWT carries it plus the username. Cookie: HttpOnly, SameSite=Strict, Secure on https. OTP: 3 wrong codes burn it, 10 minutes,
  single use (claimed atomically); reset links also last 10 minutes. In-memory sliding-window limits (`lib/rateLimit.ts`) on
  forgot / reset / verify-password / change-password / OTP send / support tickets. Every mutating API route validates its body with
  a strict Zod schema first (`lib/schemas.ts`: max lengths, number bounds, 10-digit phones, no unknown fields). Uploaded images are
  checked by their bytes (PNG / JPEG / WebP only, 5 MB), and their metadata (EXIF etc.) is stripped (`lib/imageInput.ts`). Security
  headers + CSP in `next.config.mjs` (`WHATSAPP_SERVER_URL` / `LICENSE_SERVER_URL` are read at BUILD time for `connect-src`). All raw SQL
  is tagged-template / `Prisma.sql` (parameterised); there is no `$queryRawUnsafe`. Set `DISABLE_LOGIN_THROTTLE=1` only for automated
  tests (ignored on Vercel).
  **Public legal pages:** `/terms`, `/privacy`, `/contact` speak for the shop (name, logo, address, phone, email from Settings → Shop,
  "[Contact your shop]" when empty; the delivery clause appears when delivery is on; jurisdiction = the shop's city).
  **Help & support:** *Help* (above Settings) has 10 FAQ answers and a ticket form -> `SupportTicket` (OB-YYYY-NNNN), sent to the master
  (`POST <LICENSE_SERVER_URL>/api/master/support-ticket`, `X-License-Key`); the master lists / filters them under *Support Tickets*,
  changes status (told back to the shop) and keeps an internal note (never sent). Unsent tickets are retried by the daily cron.
  **Permissions:** Settings → Users → Add / Edit User has a *Permissions* section: *Use Role Defaults* or *Customize* (22 grouped
  switches, pre-ticked from the role). Stored in `User.permissions` (JSON, null = role defaults; Super Admin is always full).
  Every check goes through `hasPermission(user, "view_bills")` (`lib/permissions.ts`; API routes use `requirePermission(...)`,
  pages use `guardPage(...)`), custom value first, then the role default; changes apply on the next request. Someone who is not a
  Super Admin but may manage users can only grant permissions they hold themselves and can't change their own. Still owner-only by
  role: cost prices / profit, UPI QR codes, WhatsApp session ID. *Change Settings* = full settings; a Manager always keeps the
  limited part (Tax / GST, alerts, reminders, WhatsApp). *Export Data* = Settings → Export Data (the per-page CSV / PDF buttons follow
  the page's own permission).
  **Category path on bills:** every place a bill line is shown (bill page, PDF, receipt, tracking page, WhatsApp text) prints the
  path of the deepest level chosen, "Branded Frame › VOGUE › VM1234" (only the levels that were chosen), under the description; it is
  left out when the description already is the path (`lib/categoryPath.ts`).
  **Password change by email code:** changing your own password (Settings → Account, or the first-login screen) emails a 6-digit
  code when the account has an email address and email sending is set up (`RESEND_API_KEY` / SMTP); the code is entered on the same
  page (valid 10 minutes, *Resend* once a minute, 3 wrong codes burn it and a new one must be requested). It is stored as a bcrypt hash in a
  `PasswordResetToken` row with `otpType = "PASSWORD_CHANGE"`. Without an email address (or email sending) the password changes with the
  current password alone.
  **App icon:** Settings → Shop → *App Icon* (square, 512×512 ideal; stored as `ShopSettings.shopAppIcon`, served publicly by
  `/api/favicon`, cached 24 h with a `?v=` version). It is the tab icon, the iOS home-screen icon and the PWA icon, and
  `/manifest.webmanifest` then carries the shop name (short name = first word). Without one the OptiBill icons are used.
  **Searchable dropdowns:** every Category / Subcategory / Variant picker (bill, stock, purchase, Settings → Categories) is a
  type-to-filter combobox (`components/SearchSelect.tsx`: contains match, case-insensitive, ↑ ↓ Enter / Esc, list opens under the
  input so it works on phones); the cascade (sub filtered by category, variant by sub) is unchanged.
  **Shared mobile numbers:** several customers may share one number (family, friends). A customer is identified by name + mobile
  (`@@unique([mobile, name])`, names compared ignoring case / extra spaces). Typing a number on the bill fills the first customer
  saved on it; *Different person?* clears the name (number stays) and the bill is saved under the typed name: a new customer on
  that number, or the existing one with that exact name. The original customer is never changed. Other people on the number are
  shown as quick choices, searching a number lists all of them, and lists / bill history carry a "Same number" tag.
  **Offer / free items:** under any item, *＋ Add offer / free item* adds a linked line (description, qty, price 0 by default and
  editable, tagged "Offer"). It is stored as a bill item with `parentItemId` pointing at the main item, prints under it as
  "→ Free: Lens Cleaner 30 ML" (price ₹0.00, total "Complimentary"; a priced offer prints "→ Offer: …") on the PDF, bill page,
  receipt, tracking page and WhatsApp text, and is ignored by the sales-by-category report. It takes no stock unless *Deduct
  from stock* is ticked and a stock product chosen. Removing the main item removes its offers.
- **One link**: every bill has one *Track & Download* link (`NEXT_PUBLIC_APP_URL/track/<token>`) used in the PDF, the
  receipt and the WhatsApp message. The public page shows progress, the prescription and a *Download Bill (PDF)* button
  (a wa.me link can't attach files). After saving, the app offers *Share on WhatsApp*, or use *Save & Share WhatsApp*.
- **Categories & subcategories** (Categories page; click ▶ to expand): e.g. Frame → Rimless, Half Rim, Full Rim. Both are
  *internal*: the bill form records them (the subcategory is optional) and staff views / Reports show them, but customers only
  ever see the **Description** that was typed (PDF, receipt, WhatsApp, tracking page).
- **Stock** (sidebar → *Stock*, Super Admin / Manager): optional stock lines — Category | SubCategory (optional) | Product Name |
  Stock Count | Low Alert. Saving a bill deducts what it sells from the matching line (the subcategory's own line, otherwise the
  category's; never below 0); the bill form shows hints/warnings but never blocks saving; the dashboard lists low stock;
  *Adjust Stock* sets an exact quantity with an optional reason (kept in a small log). Deleting a bill does not restore stock.
- **Branding**: shop logo, favicon (browser tab icon), GST number and address in Settings → Shop; used on the PDF, receipt, WhatsApp message and tracking page.
- **Annual eye-checkup reminders (manual)**: **Reminders** in the sidebar (Manager and above, with a count) lists customers whose last
  bill is old enough (default 365 days, set in **Settings → WhatsApp**; the page can change it) and who were not reminded recently.
  Tick customers and press *Send to Selected*, or *Send Now* on one row; each message goes from the shop's WhatsApp and the customer
  drops off the list. Phone numbers are shown masked. **Nothing is sent automatically** (the daily cron no longer sends reminders).
  The dashboard shows "N customers due for annual checkup". The customer page still has *Send Checkup Reminder Now*.
- **Legal pages**: public **/terms** (Terms of Service) and **/privacy** (Privacy Policy), also reachable as **/tos** and **/pp**, linked from the
  login page and the sidebar. The contact details and the owner / court named in them come from `NEXT_PUBLIC_VENDOR_EMAIL`,
  `NEXT_PUBLIC_VENDOR_WHATSAPP` (or `VENDOR_WHATSAPP`), `VENDOR_BUSINESS_NAME` and `NEXT_PUBLIC_VENDOR_STATE` (see `.env.example`).
- **Low stock alerts**: each Stock line has a *Low Stock Alert Level* (0 = no alerts for it). The Stock page colours the count (red out,
  orange at or below the level, green healthy) and `/stock?filter=low` lists only low / out lines; the dashboard card shows the first 5
  (or "✓ All stock levels are healthy"). With WhatsApp connected, the owner gets a WhatsApp message when a sale, a converted quotation
  or a manual stock change brings a line to its level, and again when it runs out (not on every later sale). It goes to the owner phone
  (or the shop phone). Switch it off under **Settings → WhatsApp → Low Stock WhatsApp Alerts**. `GET /api/stock/alerts` lists the lines.
- **Bill search & quotations** (Billing): search by customer, phone or bill number (typing waits 400 ms), a collapsible filter panel
  (dates, payment status, type, payment mode; applied with *Apply Filters*), All / Bills / Quotations tabs with counts and pages of 20.
  `GET /api/bills` returns `{ bills, total, page, totalPages, counts }` (`startDate`, `endDate`, `paymentStatus=PAID|PARTIAL|DUE`,
  `type=BILL|QUOTATION|ALL`, `page`, `limit`; without `type` only bills).
  A **quotation** is an estimate: *+ New Quotation* (valid for N days, default 7), numbered `QT-YYYYMMDD-0001`, no payment, no stock
  change, no GST breakdown on its PDF ("This is a quotation, not a final invoice. Valid till …"). It is kept out of every sales,
  dues, GST, dashboard and export figure. **Convert to Bill** (while OPEN and valid) creates a real bill, deducts the stock and marks
  the quotation CONVERTED; the bill says "Converted from Quotation #…". Open quotations past their validity become EXPIRED (daily cron,
  and whenever quotations are listed).
- **Prescriptions** (optical): an Rx-pad form (OD / OS × SPH, CYL, AXIS, ADD, VISION), far / near PD, lens type, coating, frame size,
  doctor and notes. Values are checked on screen and on the server (SPH ±20 and CYL ±10 in 0.25 steps, AXIS 1–180 and only with a
  CYL, ADD 0 to +4, PD 50–80 / 45–75) and shown with a + for positive powers. The prescription page is a printable card (Print,
  Edit, WhatsApp to Customer). A customer's page has a *Prescription History* tab with Print / Edit and **Compare Power Change**
  (latest vs previous). On the bill form, a saved customer's last 3 prescriptions can be linked to the bill with *Use This Prescription*.
- **Split payments, dues and profit** (Billing / Reports):
  - A new bill takes **Cash / UPI / Card** amounts (with *Fully Paid - Cash / UPI* shortcuts); whatever is left is the balance due.
    Every bill keeps `cashAmount`, `upiAmount`, `cardAmount` and `dueAmount` next to its payment list. The bill page shows the
    breakdown and **Collect Payment** (amount, mode, notes, date); the PDF has a Payment Summary table.
  - **Reports → Daily Sales** (bills, revenue, cash / UPI / card *received that day*, credit, expenses, net cash, profit) and
    **Reports → Outstanding Dues** (filters, days overdue, WhatsApp reminder, CSV). The sidebar Reports group expands / collapses.
  - **Profit** (Super Admin only): each bill item remembers its cost price, taken from the Stock line's *Cost Price* (set in Stock, or
  - **Reports → Sales Report** – pick From / To (default: this month); lists every bill (no., date, customer, total, paid, balance,
    payment methods) with a totals row and a breakdown of money received by Cash | UPI | Online (link) | COD (Card / Other shown when
    used). Download as **PDF** or **CSV**. *Online (link)* = UPI paid through the tracking-page link; *COD* = a balance the shop
    confirmed as cash-on-delivery (payments recorded before this feature are not tagged, so they count as Cash). The breakdown sums
    the payments on the listed bills, so it always adds up to "Total collected".
  - **Expenses → Download Report** exports the currently filtered expenses (Date | Expense Name | Amount | Note, total at the bottom)
    as a PDF headed with the shop name and date range.
    updated by a received purchase). Profit = what the items earned after discounts, without GST, minus cost. Items without a cost
    price are counted and flagged because they overstate profit.
- **Export Data** (Settings → Export Data, Super Admin only): download Bills, Customers, Products/Inventory or Suppliers as CSV, or all
  four in one ZIP. Files are generated from the live database on every click. Cells that could run as spreadsheet formulas are
  neutralised. The inventory file has an empty Price column (the app stores no product price).
- **Suppliers & purchases** (Super Admin / Manager): *Suppliers* (name, GSTIN, contact, bank details; deactivate instead of delete) and
  *Purchases* (supplier invoice with items, cost price **without** GST, GST % from your billing slabs; GST amount and totals are
  calculated). A purchase marked **Received** (the default) adds its quantities to the tracked Stock — only for items with a category
  that has a Stock line and a counting unit (pcs / pairs / boxes / sets); editing a purchase takes the old quantities back first.
  Purchases have a printable PDF receipt. **Reports → GST Summary** shows Output GST (collected on bills) − Input GST (paid on
  purchases) = net GST payable, with a per-rate table, for any date range (default: this month).
- **Subscriptions (vendor use)**: every deployment has a subscription (`TRIAL` → `ACTIVE` / `EXPIRED` / `SUSPENDED`). When it is
  suspended or over, every page and API call is locked and users see a full-page "Your subscription has expired" with a
  *WhatsApp to Renew* button (`VENDOR_WHATSAPP`); within 7 days of the end a yellow banner warns (dismissible for the login).
  Existing shops are not affected (they are migrated as `ACTIVE`, no end date); only brand-new deployments start a 14-day trial.
  - **Vendor deployment**: set `MASTER_USERNAME` / `MASTER_PASSWORD` (the seed creates a Master Admin and exempts that deployment),
    `VENDOR_WHATSAPP`, `CRON_SECRET`, and connect WhatsApp in Settings. Master Admin has all Super Admin powers plus **Clients**
    (`/admin/clients`): create a client (licence key = UUID), suspend / activate, edit expiry, send a renewal reminder, notes and history.
  - **Client deployment**: set `LICENSE_KEY` and `LICENSE_SERVER_URL` (the vendor app's address). It then copies its status and end
    date from `/api/license/check` (re-checked every 10 minutes, every minute while locked) and applies the store details you
    pre-filled the first time it links.
  - **One-click client deployment** (vendor deployment, `/admin/clients` → *Deployment* column): **🚀 Deploy** creates a Prisma
    Postgres database and a Vercel project (from this GitHub repo, `main`) for the client, with its own `DATABASE_URL`,
    `DIRECT_URL`, `JWT_SECRET`, `CRON_SECRET`, `LICENSE_KEY` and `LICENSE_SERVER_URL`, then starts the first build (the repo's
    `vercel.json` runs the migrations and the seed, which creates the owner's first login). The page polls the status
    (Not deployed → Deploying… → Live / Failed); the first login's password is shown **once**. Prisma's reply is logged with every secret masked (`[prisma-db]` lines in the Vercel function logs). If it holds no direct `postgres://` address, `DIRECT_URL` is set to the `prisma+postgres://` URL and the client's build runs `prisma db push` (`PRISMA_DB_SYNC=push`, see `scripts/db-sync.mjs`) instead of `prisma migrate deploy`. **🗑 Teardown** (type the shop's name)
    deletes the Vercel project and the database. Needs these env vars on the vendor deployment: `PRISMA_SERVICE_TOKEN`,
    `VERCEL_API_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME` (optional: `VERCEL_TEAM_ID`, `GITHUB_REPO_BRANCH`, `PRISMA_DB_REGION`);
    SMTP / vendor-contact settings that exist here are copied to each client. The Vercel account needs the GitHub app installed
    on the repo. A client's live address is saved as its *Deployment URL*.
  - A daily Vercel cron (`/api/cron/check-subscriptions`, 09:00 UTC, protected by `CRON_SECRET`) marks ended clients `EXPIRED` and
    sends the 7-day WhatsApp + email reminder.
- **Install as an app (PWA)**: open the site in Chrome / Edge on a PC, tablet or phone and choose *Install OptiBill* (or, on iPhone,
  Share → Add to Home Screen). It then opens in its own window with shortcuts for New Bill, Customers and Dashboard. The service
  worker (`public/sw.js`) only keeps static files; pages and `/api/` data are never cached, so nothing private stays on a shared
  computer. The icons are the committed PNGs `public/icon-192.png` and `public/icon-512.png`.
- **UPI QR** (Settings → Payments): up to two UPI slots, each with a UPI ID, a name and your own QR image (JPG/PNG, max 300 KB).
  Switch on *Show UPI on bills* and a **Scan to Pay** card (QR images side by side, name and ID under each, "Amount Due" when
  there is a balance) appears on the bill page and the new-bill page ("Show this to customer to collect payment"), and in the
  PDF (35 mm QRs). A slot with a UPI ID but no image gets a QR generated for the amount due instead. The customer's tracking
  page still shows its "Pay Now" QR for slot 1. Free — no gateway; mark the bill as paid when the money arrives.
- **Password reset**: Super Admins and Managers have an email; *Forgot Password?* on the login page emails a single-use link
  (valid 1 hour; only a hash of the token is stored). Staff accounts have no email: a Super Admin resets their password in
  Settings → Users → Edit → *Reset Password*. A new password signs that user out everywhere.
- **GST** (Settings → *Tax / GST*, Super Admin and Manager): switch on, keep a list of slabs (5 / 12 / 18 % by default,
  add or delete your own) and pick a default rate. Prices are **GST-inclusive**: the tax is taken out of the price, never added
  on top — `GST = amount × rate ÷ (100 + rate)`, so ₹1,180 at 18 % is taxable ₹1,000 + GST ₹180 (CGST ₹90 + SGST ₹90) and the
  customer still pays ₹1,180. Each bill item gets a GST dropdown (or "No GST"); the form, the bill page and the PDF show the
  breakdown per rate. A bill-level discount reduces the tax too, because GST is worked out from what the customer actually
  pays. The PDF says **TAX INVOICE** (with a Tax Breakdown table and the GSTIN) or just **INVOICE** when there is no GST.
  A bill keeps the GST rates it was made with, even if GST is switched off later.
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
- **Edit / delete (Super Admin and Manager only)**:
  - *Customers*: **Edit** and **Delete** on the customer list and the customer page. Delete is a soft delete: the customer
    disappears, their bills and prescriptions stay (bills then show "Deleted Customer") and the mobile number can be used again.
  - *Bills*: **Edit Bill** (`/billing/<id>/edit`, the same form as New Bill, filled in) and **Delete Bill**. Saving an edit
    recalculates every total and moves stock (old items put back, new ones taken out); deleting puts the stock back.
  - *Subcategories*: **Settings → Categories** lists every category with its subcategories (add inline, delete with a warning
    if past bills used it). The item form shows the SubCategory dropdown once a category is picked.
- **WhatsApp from your own number** (optional): deploy `whatsapp-bridge/` on Render and set `WHATSAPP_SERVER_URL` +
  `WHATSAPP_API_KEY` on Vercel (client deployments made from the vendor panel get them copied). Each shop's **Session ID**
  (`<shop-name>-<random>`) is made automatically the first time it is needed and never changes by itself; the shop owner sees
  it (read-only, with Copy and a *Regenerate* link) in **Settings → WhatsApp**. Super Admin and Manager just press
  **Start WhatsApp** and scan the QR code (WhatsApp → ⋮ → Linked Devices → Link a Device). You can then
  - turn on **auto-send** of a message when a bill is created and/or when its order status changes (customers with a mobile
    number only; sending happens after the bill is saved, so a slow or offline server never blocks billing),
  - press **📱 Send WhatsApp** on any bill to send an editable message to the customer,
  - press **Send Test Message** to try it on the shop's own number.

  The API key is never sent to the browser (the owner only sees the server's domain). For safety the server address must be a public
  `https://` address (local addresses are refused in production). Redeploy the Render server once so it can show the
  connected phone number.
- Extra API beyond the spec: `GET /api/reports?from=&to=`.
- PDFs are generated in the browser (`lib/pdf.ts`). jsPDF's built-in fonts have no ₹ glyph, so a small subset of DejaVu Sans is embedded (`lib/pdfFont.ts`) and the PDF shows ₹ like the rest of the app.

## WhatsApp disconnect alerts

- `GET /api/whatsapp/status` returns `{ connected, status }` (`connected`, `disconnected`, `not_configured` or `error`), kept for 60 seconds.
- A red banner on the dashboard and a red dot next to **WhatsApp** in the sidebar show while WhatsApp is disconnected; the 🔔 bell in the top bar lists the last 10 notifications.
- `/api/cron/check-whatsapp` (daily at midnight, `vercel.json`, protected by `CRON_SECRET`; Vercel Hobby only allows daily crons) records connected ↔ disconnected changes as notifications. The dashboard re-checks every 2 minutes and records the same changes while someone has the app open, so alerts are near real-time.
- A bill is always saved, even when its automatic WhatsApp message fails; the failure shows up in the bell.

<!-- Redeploy marker: 2026-12-02T04:56Z -->

- **One request per page for the shell:** `GET /api/app-state` returns `{ notifications, whatsapp, reminders }` (the bell, the WhatsApp banner / sidebar dot and the Reminders badge), read by a single SWR hook (`lib/useAppState.ts`, re-checked every 2 minutes), so a page load wakes one serverless function instead of three. The separate `/api/notifications`, `/api/whatsapp/status` and `/api/reminders/count` endpoints still exist.

## Recycle Bin

- Deleting a customer, bill, prescription or stock line **moves it to the Recycle Bin** (`deletedAt`, no row is removed); categories and sub-categories already worked this way. Every read of those models skips deleted rows (`lib/softDelete.ts`, a Prisma client extension), so a deleted record never shows up in a list, search, picker, report or total.
- `/recycle-bin` (Super Admin and Manager; password gate per browser tab): filter by type / date / search, **Restore**, **Delete Forever** and **Empty Bin** (Super Admin only; Empty Bin asks for the password again). API: `GET /api/recycle-bin`, `POST /api/recycle-bin/restore`, `DELETE /api/recycle-bin/permanent`, `POST /api/recycle-bin/restore-all`, `POST /api/recycle-bin/empty`.
- A deleted bill keeps its items, payments and delivery requests (they come back with it); its stock is put back when it is deleted and taken again when it is restored. A deleted bill's number is never handed out again.
- Deleting a customer also puts their prescriptions in the bin; restoring the customer brings them back.
- The daily cron (`/api/cron/check-subscriptions`) removes everything that has been in the bin for more than 30 days and logs how many records it purged. Categories still used by past bills are kept (hidden) so old bills keep their history.

## Home delivery

- **Settings → Delivery:** choose a **fixed** charge, a **per-km** rate, or **Tiered (fixed zones)**. "Minimum order for delivery" is internal: it only decides whether delivery is offered for a bill and is never shown to, nor sent to, a customer (the public bill-PDF data carries no delivery settings).
- **Tiered zones** (2–3 zones, stored as JSON in `ShopSettings.deliveryChargeTiers`): e.g. *Up to 5 km → ₹50*, *Beyond 5 km → ₹100*; with 3 zones the middle ones are "Up to N km" (distances must rise) and the last is "Beyond". The customer may enter their distance on the tracking page; if they don't, only cash on delivery is offered, the charge stays unset, and the shop picks the zone in the delivery panel of the bill page before it can confirm (for COD the shop may also change the zone; a UPI payment for a known zone can't be changed).
- **Tracking page** (`/track/<code>`): when delivery is on and the bill reaches the minimum, a highlighted "Want it delivered to your door?" card opens the request form (address, then cash on delivery or UPI). UPI shows a QR for the exact charge, an "Open in PhonePe / GPay / Paytm" deep link (`upi://pay?pa=…&pn=…&am=…&cu=INR&tn=Delivery for Bill …`, no gateway) and the shop's WhatsApp link; the shop verifies the payment itself.
- The request is stored on the bill (`deliveryRequested`, `deliveryAddress`, `deliveryPaymentMethod`, `deliveryStatus` REQUESTED → CONFIRMED → OUT → DELIVERED, `deliveryCharge`) and the shop gets a bell notification. On the bill page the shop confirms or cancels it; "Out for Delivery" is only offered for orders that asked for delivery, and setting it sends the customer a WhatsApp message (when "auto-send on status change" is on).
- A client deployment's shop name starts as the client's name (`SHOP_NAME`, set by the deploy pipeline) until the owner changes it in Settings → Shop.

## Paying the balance from the tracking page

- A bill with a balance due shows a highlighted **💳 Balance Payment Due** card (above the delivery card, whatever the delivery settings): **Pay via UPI** or **Pay at Store / on Pickup**. The balance is always read from the bill on the server; the browser only sends the method.
- UPI shows "✅ Paying to: <shop> / UPI ID", the amount breakdown, one QR and one deep link whose note is `OPTIBILL-<bill>-BALANCE` (or `-DELIVERY`, or `-BALANCE+DELIVERY` when the balance is paid together with a home delivery). Nothing is confirmed automatically: it is a claim until the shop checks its UPI app.
- Stored on the bill: `balancePaymentMethod` (UPI / COD / STORE), `balancePaymentStatus` (PENDING / CONFIRMED / REJECTED), `balancePaymentAmount`. On the bill page the shop uses **✅ Mark Balance Paid** (adds a normal payment, UPI or Cash; the bill becomes Paid when nothing is due) or **❌ Not Received**. A combined UPI payment is answered by the delivery's own Confirm / Cancel buttons (confirm = balance paid + delivery confirmed; cancel rejects both).

- **Shop and customer messages:** when a customer submits a payment claim or a delivery request, the owner gets a bell notification and a WhatsApp message (owner number if set, else the shop phone) with the bill link; if WhatsApp is down only the bell is left. When the shop marks a balance paid, or confirms a UPI payment with its delivery, the customer gets a confirmation (sent with the other automatic customer messages, so it follows "auto-send"). Payments that came in through the tracking link are marked "🌐 Paid via tracking link" with their reference in the bill's payment list.

## Category → Subcategory → Variant

- A third level, **Variant** (e.g. Lens → Progressive → Index 1.60), is managed under each subcategory in Settings → Categories (add / edit / delete; subcategories can now be renamed too). Deleting is a soft delete like categories (also visible in the Recycle Bin; deleting a subcategory deletes its variants with it).
- Bill lines and stock lines pick Category → Subcategory → Variant with three cascading dropdowns (each level below the category is optional). The description auto-fills as "Lens Progressive Index 1.60" while it is empty or still the auto text. The product list follows the choice: a variant shows its own products (else its subcategory's, else the category's); a subcategory shows everything under it; a category shows everything under it. Stock is taken from the picked product, else the most specific line (variant, then subcategory, then category).
- Purchases still use Category / Subcategory only.

## Purchases → stock, and GST in the cost price

- A purchase line can be linked to Category → Subcategory → Variant (optional). When a purchase is **Received**, each line with **Update stock on receive** ticked (default) brings its goods into Stock: a stock line with the same product name (in the chosen category first) is increased, otherwise a new stock line is created in the chosen category (a line with no category can only add to an existing product of that name). Only pcs / pairs / boxes / sets move stock. **This purchase does not update stock** switches every line off (services, packaging ...). Each line remembers what it added, so editing a purchase takes back exactly that.
- A stock line's cost price can be entered **with or without GST** (`costPrice` as typed, `costPriceIncludesGst`, and the GST % to take out, `costGstRate`). The form shows the effective cost without GST; profit, bill profit and the stock export always use that GST-exclusive cost. A received purchase sets the cost to its price without GST.
- Several products can now share a category / sub-category / variant (the same product name twice in one place is the duplicate).

## Paying by any UPI app, and coming back from one

- **Android:** under PhonePe / GPay / Paytm the tracking page has a collapsible **Pay with any UPI app**: the customer types their own UPI ID (checked as `name@bank`), taps **Generate Payment Link** and the phone's own app chooser opens with `upi://pay?pa=<shop UPI>&pn=<shop>&am=<amount>&cu=INR&tn=…`. The shop's UPI ID and a **Copy** button are shown there too.
- **iPhone / iPad** (detected from the user agent): the app-specific links do nothing, so they are not shown. The customer gets **Copy UPI ID**, the shop's QR at 200×200 ("Scan to Pay") and "Open any UPI app → Scan QR or enter UPI ID manually". **Pay at Store** stays.
- **Shop location and delivery by GPS:** Settings → Shop has a **📍 Shop Location** card (`ShopSettings.shopLat` / `shopLng`, "Use My Current Location" or "Open in Map"). With a location saved and tiered / per-km delivery on, the delivery form offers **Allow location to auto-calculate delivery charge**: straight-line (Haversine, `lib/distance.ts`) distance from the shop, fed into the normal zones. If the customer refuses, they type the distance as before. The security header `Permissions-Policy` therefore allows `geolocation=(self)` (camera and microphone stay off).
- **Migration to run before deploying:** `20270110000000_shop_location` (two nullable columns).

## Bulk delete

- Bills, Customers, Stock, Purchases, Expenses and Settings → Categories (categories, subcategories, variants) have a checkbox on each row (shown on hover, or all the time once anything is ticked and on phones), a "select all on this page" box and a floating **N selected · Delete selected · Cancel** bar with a confirmation. No bulk edit.
- API: `DELETE /api/<section>/bulk` with `{ "ids": [...] }` (1–200) → `{ "deleted": n, "failed": [{ "id", "reason" }] }`. Each id goes through that section's own single-delete code, so the same permission, stock restore, soft delete / Recycle Bin and "in use" rules apply. Customers: `deletePrescriptions: true` is sent by the page (it says so in the confirmation). Expenses are removed outright (as the single delete does).

## Variants created inline, Received purchases

- In a bill line, a stock line and a purchase line, typing a variant that does not exist offers **+ Create variant '…'** as the last choice: it is saved under the chosen subcategory (`POST /api/variants`) and picked. Settings → Categories keeps **+ Add Variant** under each subcategory.
- A purchase moves into stock when it becomes **Received**: on creation with that status, or with the **Mark as Received** button on its page (`POST /api/purchases/<id>/receive`, one transaction, refused the second time so stock is never added twice). Same product + category/sub/variant → quantity added; otherwise a new stock line (cost price, no selling price, low-stock alert 5). Lines with "Update stock" off, or purchases flagged "does not update stock", are skipped. Deleting a Received purchase takes its stock back; restoring it from the Recycle Bin adds it again.

## Request payment on WhatsApp, and email setup

- A bill with a balance, a customer phone and a connected WhatsApp shows **💬 Request Payment on WhatsApp** (bill page, and right after a new bill is saved): `POST /api/bills/<id>/send-payment-request` sends one message with the amounts and the `/track/<code>` link (the tracking page has every payment option and the QR). Limited to 5 per bill per 10 minutes. Failure: "WhatsApp not connected. Please check Settings."
- **Email (OTP, password reset) needs `RESEND_API_KEY` (and `EMAIL_FROM`, a sender Resend has verified) on every deployment.** Without a key, production logs `RESEND_API_KEY not set` and the app says "Email service not configured for this shop. Please contact support." The first-login `/change-password` page never asks for an email code. In Settings → Change password only a **Super Admin** is asked for the emailed code (their account guards the shop); a **Manager or Staff** member changes the password with just the current one, so a deployment without email still works for them. A Super Admin on a deployment without `RESEND_API_KEY` sees "Email not configured. Please contact OptiBill support to set up email for your account."

## First login, thermal receipts, UPI at the counter, balance collections

- **No redirect loop after the first password:** the login cookie carries a "must change password" flag for the middleware. After the change the cookie is re-issued from the database (flag off) and the page does a full load of `/dashboard`. If an old cookie still carries the flag while the database says it is cleared, `/change-password` hands the user to `/api/auth/refresh-session`, which re-issues the cookie and goes to the dashboard. The middleware only redirects a page being opened (GET / HEAD) to `/change-password`; APIs stay blocked until the password is set.
- **Thermal receipt:** the bill page has **🖨 Print A4** (the PDF, as before) and **🧾 Thermal Receipt**, which opens `/bills/<id>/thermal?token=<the bill's tracking code>` in a new tab: 80mm (302px) monospace, no logo, shop name/address/phone, bill info, items as qty / name / price, subtotal, discount, Grand Total, paid, balance, payment modes, a compact prescription line (`R: SPH CYL AXS`, `L: …`), the tracking link and "Thank you!". It prints by itself 300ms after loading (`@page { size: 80mm auto; margin: 0 }`). It needs no login but the right token (a wrong or missing one is a 404). `&w=58` gives a 58mm roll (219px); the 58mm button on the bill page appears once a shop has `printerWidth: "58mm"` (that setting does not exist yet). The older login-only `/receipt/<id>` page still works.
- **Record Payment with UPI:** choosing UPI in the dialog adds **📱 Show QR for Customer to Scan** (the shop's QR at 250×250 with its UPI ID, or just the ID with "Ask customer to enter this UPI ID in their app") and **💬 Send Payment Request on WhatsApp** ("✓ Sent!"). After sending, the dialog asks `GET /api/bills/<id>/payment-status` every 5 seconds (up to 10 minutes): when the customer files "I have paid" on the tracking page it offers **✅ Yes, received** (the shop checks its UPI app first: nothing is added to the bill until the shop confirms), and when the balance reaches 0 the dialog closes with "✅ Payment confirmed by customer!". The amount field and **Save payment** still work as before.
- **Balance Collections Today (dashboard):** each payment on a bill carries its own `paidAt`, so no new column was needed. Payments received today on bills made on an EARLIER day are "balance collections" (same rule as "dues collected" in the daily report): total, number of payments and per mode (`balanceToday` in `/api/dashboard`). **Collected Today** = what today's bills collected + these. Today's Sales / Bills still count only bills created today, and Today's Payment Modes now includes the balance payments (it is "money received today").

## Home-screen icon, yearly bill numbers, stock import, advance payments

- **Add to Home Screen shows the shop's logo:** pages link `/api/manifest.json` (built from Settings: shop name, and icons `/api/favicon?size=192` / `?size=512`). `/api/favicon?size=…` returns a square PNG (made with `sharp`): the logo fitted inside the middle 80% on white, so a wide logo is not stretched or cut by a phone's round / squircle mask. The apple-touch-icon is the 192px one. Without an uploaded icon the manifest uses `public/icon-192.png` / `icon-512.png`. The old `/manifest.webmanifest` address still answers with the same content.
- **Bill numbers are yearly:** `2026-0001`, `2026-0002` … The counter lives in Settings (`billYear`, `billCounter`), is taken inside the same locked transaction that saves the bill, never reuses a number (not even one in the Recycle Bin) and starts again at 1 on the first bill of a new year. Old numbers (`20261203-0005`) are not touched. Quotations keep `QT-YYYYMMDD-0001`.
- **Stock import (Stock page):** **⬇ Download Template** (`GET /api/stock/template`, an .xlsx with the header, two example rows and a note) and **⬆ Upload Stock** (`POST /api/stock/bulk-upload`, .xlsx / .xls / .csv, 4 MB, 500 rows at most, 10 uploads per 10 minutes, needs the Edit Stock permission). Columns are found by header name. A row with no Name is skipped (so are the template's "Example:" / "Note:" rows); Category, Subcategory and Variant must already exist (any letter case), otherwise that row is reported. A line with the same name in the same category / subcategory / variant gets the quantity ADDED (and cost / selling price / alert replaced when given); otherwise a line is created. Reply `{ created, updated, skipped, errors: [{ row, reason }] }`. The Supplier column is accepted but not stored (a stock line has no supplier field).
- **Categories tree:** Category → Subcategory (▶ / ▼ toggle, "Branded · 3 variants") → its variants (✏ / 🗑 each, and an "Add variant under …" box with Enter or **+ Add**).
- **Advance payment before the bill is saved:** on the new-bill screen, with a customer phone and a UPI amount, **💬 Request Payment** (`POST /api/pending-payment`) WhatsApps the customer a link to `/pay/<id>` (a random id; same UPI options as the tracking page: PhonePe / GPay / Paytm, any UPI app, copy UPI ID, QR; iPhone: copy + QR). The screen asks `GET /api/pending-payment/status?sessionKey=…` every 4 seconds: "✅ ₹X received! Proceed to save bill." (the bell also shows "Payment of ₹X received from …"), or "⚠ Payment request expired" after 30 minutes. As with the tracking page, "Yes, I've paid" is the customer's word: the shop still checks its UPI app. Saving the bill ties the request to it (`POST /api/pending-payment/link`, status `linked`, `billId`). Table `PendingPayment`.
- **Migrations to run before deploying:** `20270111000000_yearly_bill_counter` and `20270112000000_pending_payment` (and `20270110000000_shop_location` if not yet applied). New npm packages: `sharp`, `xlsx`.

## UPI buttons on every payment page (`components/UpiPaymentButtons.tsx`)

- One component serves `/pay/<id>` (advance), `/track/<code>` (balance, delivery) through `UpiPayPanel`. **[PhonePe] [Google Pay] [Paytm]** show on Android (`intent://…#Intent;scheme=…;package=…;end`) and on iPhone / iPad (`phonepe://pay`, `tez://upi/pay`, `paytmmp://pay`); a computer has no UPI apps, so it gets only the QR and **Copy UPI ID**. The links are built by `buildUpiLinks()` in `lib/upi.ts` and are real `<a href>` links (the most reliable way to open another app on an iPhone). The shop's UPI ID is always `pa=`.
- **Pay with any other UPI app:** the customer types their own UPI ID, then **Open in PhonePe / GPay / Paytm / any UPI app** (the last uses `upi://`). Their ID is never the recipient: it only goes into the note, `tn=From:<their id>-Bill-<reference>`, so the shop can tell who paid.

## Money is recorded only when the SHOP confirms it

No customer action on any page records, claims or confirms a payment. The customer pages (`/pay/<id>`, the balance card on `/track/<code>`) show only HOW to pay: [PhonePe] [Google Pay] [Paytm] (intent:// on Android; phonepe:// tez:// paytmmp:// on iPhone / iPad), "Pay with any other UPI app" (the customer's own UPI ID goes only into `tn=From:<id>-Bill-<ref>`, the shop stays `pa=`), Copy UPI ID and the QR, plus a static note: "Pay ₹X to <shop> / UPI ID … After paying, your payment will appear in the shop's UPI app. The shop will confirm and update your bill." There is no "I have paid" button, no countdown and no detection of coming back.

- **Advance (new-bill screen):** **💬 Request Payment** only sends the WhatsApp request (it never opens the QR: that is the separate **Show QR** button; the UPI box's "leave the field → show QR" is skipped when the tap was on Request Payment). It then shows "⏳ Payment request sent. When customer pays, you will get a notification on your PhonePe/GPay app. Then tap below to confirm." and a button **✅ I checked my UPI app — ₹X received — Confirm** (`POST /api/pending-payment/<id>/shop-verify`, needs a login), which fills the UPI amount and says "✅ ₹X confirmed by you. Proceed to save bill."
- **`PendingPayment.status`:** `pending` → `shop_verified` (set only by the shop) → `linked` (attached to the saved bill), or `expired` after 30 minutes. The old public `/confirm` endpoint is gone.
- **Balance:** the tracking page no longer accepts "UPI" claims (`POST /api/track/<code>/balance` takes only the "I will pay at the shop" note). The shop opens the bill → **✅ Confirm ₹X received (UPI)** (or Record Payment) → after checking its own UPI app. The **Record Payment** dialog (UPI) has Show QR, Send on WhatsApp, Show Payment Page and the same confirm button; it polls nothing.
- **Bell:** when a customer opens a payment link the shop gets "Customer opened payment link for Bill #2026-0005 (₹500)" (or "…for the advance of ₹500") so it knows to watch its UPI app (`POST /api/track/<code>/opened`, `POST /api/pending-payment/<id>/opened`; public, record nothing, one message per half hour).

## OptiBill Companion (Android) — automatic detection from the shop's own phone

`android/OptiBillCompanion/` is a tiny dependency-free Kotlin app (see its README for building and installing the APK; it is not on the Play Store). It runs on the shop owner's phone, reads the "money received" notifications that PhonePe / Google Pay / Paytm / BHIM / bank apps show there, and reports the amount to `POST /api/shop/payment-notification`.

- **Sign-in:** the app signs in with the owner's OptiBill username and password through `POST /api/companion/login` (the web login's own lockouts and security log apply). It gets a **companion token** (scope `companion`, no role, 365 days) that is accepted only by the notification endpoint: as a cookie or on any other API it is refused. A password change, deactivation or a missing "create bills" permission ends it.
- **Matching:** exactly ONE waiting advance request (`pending`, asked for in the last 30 minutes, not expired) with exactly that amount, and only if the notification came after the request. It becomes `shop_verified` with `paymentApp = auto_<app>` and the bell says "₹500 auto-detected from PhonePe notification". Two requests with the same amount are never guessed: the bell says so and the shop confirms by hand. Nothing in a bill changes until the shop saves the bill.
- **New-bill screen:** after "Request Payment" it asks the server every 3 seconds and shows "✅ ₹500 auto-detected from PhonePe notification. Proceed to save bill." (the manual "✅ I checked my UPI app — Confirm" button stays while waiting).

## Payment QR codes are drawn fresh, never stored

- **Advance payment requests:** `GET /api/pending-payment/<id>/qr` draws the QR (PNG, `qrcode` package) from the live request each time it is asked for: `upi://pay?pa=<shop UPI>&pn=<shop>&am=<amount>&cu=INR&tr=<reference>&tn=OptiBill`. Response headers `Cache-Control: no-store, no-cache, must-revalidate`. It answers **410 Gone** when the request is not `pending` any more (shop-verified, linked, expired) or is older than 30 minutes, so a saved screenshot is useless afterwards. Pages show it as `<img src="/api/pending-payment/<id>/qr">` (the `/pay` page and the new-bill screen after Request Payment); never as a data URL.
- **Balance on the tracking page:** the same idea at `GET /api/track/<code>/qr` (the amount is the bill's balance; 410 once nothing is due).
- **Reference:** `PendingPayment.upiReference` (`OB-<10 characters of the id>-<6 random>`, unique, within the UPI 35-character limit) is the only thing stored; the QR is derived from it. The same `tr=` is added to the PhonePe / Google Pay / Paytm links on `/pay`. Migration `20270113000000_pending_payment_reference`.
- **The shop's own QR (no amount):** `GET /api/shop/1/qr` (`?slot=2` for the second UPI) draws `upi://pay?pa=<UPI ID>&pn=<name>&cu=INR` from Settings each time (same no-store headers; 404 with no UPI ID). It is the counter QR in the Record Payment dialog, the "Scan to Pay" of a fully paid bill and the live preview in Settings → Payments. (The new-bill screen has no "Show QR" button: after "Request Payment" it shows that request's own QR, with its `tr=` reference and `url=` alert, next to the Confirm button.) **No QR image is uploaded or stored any more** (migration `20270114000000_drop_static_qr` drops `upiQr1Base64`, `upiQr2Base64` and their two labels). Where an amount is known, the bill page and the PDF draw a QR for that amount in the browser (memory only), and so does the delivery form (its amount depends on what the customer types).
- **Changing where customers pay:** because every QR follows the UPI ID, changing a UPI ID (or which one is primary) is owner-only and asks for the owner's password, checked again by the server.

## Matching a bank / notification message by its reference

`lib/paymentReference.ts` finds the payment reference (`OB-XXXXXXXXXX-XXXXXX`, the `tr=` of a request's QR and links) in a message text (lower case and spaces / underscores for the dashes are accepted). `POST /api/shop/payment-notification` (the Companion app) uses it first: the request with that reference is the match (its amount must agree, it must still be waiting and not expired). A reference that matches nothing never falls back to guessing by amount; with no reference in the text the single-waiting-request amount rule applies as before. The WhatsApp bank-alert reader (below) uses the same matching (`lib/paymentMatch.ts`); a Gmail reader does not exist yet.

## Bank credit alerts on WhatsApp

- **There was no incoming-message handler before:** the WhatsApp server (`whatsapp-bridge/`) only sent messages. It now keeps the last 2 hours of incoming one-to-one text messages **in memory** (nothing logged or forwarded) and serves `GET /sessions/<id>/incoming?from=<numbers>&since=<ms>`, which returns only messages from the numbers asked for (none when no number is named). **The bridge must be redeployed on Render for this to work.**
- **Who is trusted:** anybody can WhatsApp the shop, and a sender's display name ("HDFC Bank") is typed by the sender, so matching on bank names would let a customer, who knows the amount and the OB… reference from their own payment link, confirm their own payment. Only the sender's **number** is trusted: the owner enters the bank's WhatsApp number(s) in **Settings → Payments → Bank alerts on WhatsApp** (owner only, password-confirmed, at most 5; empty = off). Without that setting nothing happens.
- **How it runs:** while a payment request is waiting, the new-bill screen's status check (every 3 seconds) calls `pollBankAlerts()` (`lib/bankAlertPoll.ts`, at most once per 4 seconds), which fetches the recent messages from those numbers and reads each with `parseBankCredit()` (`lib/bankAlert.ts`). A credit alert is matched by its OB… reference first, else by the exact amount when exactly one request waits (`lib/paymentMatch.ts`, shared with the Companion app): status `shop_verified`, `paymentApp = auto_whatsapp`, bell "₹500 auto-detected from bank alert on WhatsApp", and the screen shows "✅ ₹500 auto-detected from bank alert on WhatsApp. Proceed to save bill."
- **Only credits count:** "credited / received / deposited / credit of" with an amount (₹500, Rs.500, INR 500, 500.00, with commas). Ignored: anything with debited / withdrawn / sent to / paid to / spent / purchase (so "debited to … credited to …" is NOT a credit), failures, refunds, reversals, interest, cashback, collect requests, OTPs, reminders, "will be credited", and balance lines ("Avl Bal Rs …" is not the payment). A message from before the request was made is ignored.
- **Limits:** WhatsApp may identify a business by an internal id instead of its phone number, in which case the number is not available and that message cannot be trusted; few banks send credit alerts on WhatsApp at all (most use SMS). The manual confirm button remains. Migration `20270115000000_bank_alert_numbers`.

## Who confirmed a payment request, and the `url=` alert

- **`PendingPayment.confirmedVia`:** `manual` (the shop tapped Confirm), `companion` (the Android app on the shop's phone) or `whatsapp` (a bank alert from a number the owner trusts). Only those three server paths set it; no customer-facing request can. The new-bill screen says so: "✅ Confirmed manually", "✅ ₹500 detected from app notification", "✅ ₹500 detected from bank alert on WhatsApp".
- **`url=` is an alert, never a confirmation:** payment QRs and the PhonePe / GPay / Paytm links on `/pay` now carry `url=<site>/api/upi/callback?ref=<reference>`. `GET /api/upi/callback` is public and unsigned (anyone holding the reference can open it with any `Status` / `Amount` / `txnId`), so it only sets `PendingPayment.returnedAt`, rings the bell ("Customer's UPI app may have returned (₹500): check your UPI app and confirm") once, and answers `200 {"status":"ok"}` whatever the reference is. A browser (`Accept: text/html`) with a known reference is redirected to `/pay/<id>?paid=1`; that page shows "✅ Payment received. Thank you!" only when the request is already `shop_verified` / `linked`, the parameter itself does nothing. The new-bill screen shows "👀 Customer's UPI app may have returned — check your UPI app and confirm" and highlights the Confirm button. Whether a UPI app opens `url=` at all is up to the app, and it may reject a link carrying it: please test one real payment in PhonePe, Google Pay and Paytm. Migration `20270117000000_upi_callback`.

## UPI links and QRs carry no `url=` and no `tr=` (urgent fix)

A `url=` (and a `tr=`) in a UPI link or QR marks the payment as a registered-merchant payment, and apps refuse it for an ordinary UPI ID ("merchant cannot receive payment at this time"). So the payment QR (`/api/pending-payment/<id>/qr`, `/api/track/<code>/qr`) and the PhonePe / GPay / Paytm / any-app links are now plain: `upi://pay?pa=…&pn=…&am=…&cu=INR&tn=<reference>`. **The payment reference (`OB-XXXXXXXXXX-XXXXXX`) travels in the note (`tn=`)**, which normally shows in the bank's credit message, so the WhatsApp / Companion matching by reference still works. `/api/upi/callback`, `returnedAt` and the "UPI app may have returned" hint stay in the code but nothing links to them. Where the customer types their own UPI ID the note is `From:<their id>-Bill-<reference>` (UPI notes are limited to about 50 characters, so a very long ID can cut the reference off).

## UPI strings: the minimum, and the customer's "Paid? Tap to confirm"

- **The strings (checked at the time of writing):** payment QR `upi://pay?pa=shop@upi&pn=Shop%20Name&am=500.00`; the PhonePe / GPay / Paytm links are the same fields inside `intent://pay?…#Intent;scheme=upi;package=com.phonepe.app;end`, `intent://upi/pay?…scheme=tez…`, `intent://pay?…scheme=paytmmp…` (Android) and `phonepe://pay?…`, `tez://upi/pay?…`, `paytmmp://pay?…` (iOS). **No `cu`, `tn`, `tr` or `url`, and the `@` of the UPI ID is written as is**: `lib/upi.ts upiPa()`. A URL-correct `shop%40upi` is read without decoding by some UPI apps, which then refuse the payee. The shop's own app QR writes `name@bank` as is. The reference (`OB-…`) is therefore no longer carried in any QR or link: bank-alert matching works by amount only until a field the apps accept is found.
- **Test QR codes:** Settings → Payments → "Test QR codes" (owner) shows four ₹1 QRs to scan on a real phone: 1 minimal, 2 + `cu=INR`, 3 + `cu=INR` + `tn=test`, 4 minimal with the old `%40`. The same pictures are `GET /api/shop/1/qr?slot=1&test=bare|cu|tn|encoded`. Whichever fail tell which field (or the encoding) the apps refuse.
- **Customer confirm:** `/pay/<id>` has a large green **✅ Paid ₹500? Tap to confirm** under the payment options. `POST /api/pending-payment/<id>/customer-confirm` (public) sets `shop_verified` with `confirmedVia = customer`, rings the bell ("<name> confirmed they paid ₹500. Check your UPI app."), and the new-bill screen shows "✅ ₹500 confirmed by customer. Proceed to save bill." This is the customer's word, nothing can check it; the shop decided that is acceptable. The same button is on the balance card of the tracking page (`✅ Paid ₹600? Tap to confirm`): it files the usual PENDING balance claim (bell + the bill page's "Mark Balance Paid / Not received"); nothing is added to the bill until the shop records it. The home-delivery form's UPI option submits with "I have paid, submit request".
