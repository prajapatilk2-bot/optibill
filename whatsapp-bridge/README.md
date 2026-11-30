# OptiBill WhatsApp Server — Deploy to Render

One small server in the cloud that sends WhatsApp messages for **many shops**. Each shop is a "session" with its own
WhatsApp number. It is separate from the OptiBill website on Vercel.

## Deploy Steps (one-time, done by you as the software provider)

1. Go to https://render.com → Sign up free
2. Click "New" → "Web Service"
3. Connect your GitHub account → select optibill repo
4. Set Root Directory: whatsapp-bridge
5. Build Command: npm install
6. Start Command: npm start
7. Plan: Starter ($7/month)
8. Add environment variable:
   MASTER_API_KEY = any long secret (e.g. optibill-secret-2024-xyzabc)  — at least 12 characters; the server refuses to start with a short or placeholder key
9. Click "Create Web Service"
10. After deploy, copy your Render URL: https://optibill-whatsapp.onrender.com

## Add Persistent Disk (important — saves WhatsApp sessions across restarts)
1. Go to your service → "Disks" tab
2. Add disk: Name=wa-sessions, Mount Path=/opt/render/project/src/wa_credentials, Size=1GB ($0.25/month extra)

Without the disk, every restart or redeploy forgets all logins and every shop has to scan their QR code again.
The server automatically stores its logins on that mount path when it runs on Render (you can also set the environment variable
`CREDENTIALS_DIR` to the same path, as `render.yaml` does).

> `render.yaml` describes the same setup for Render's "Blueprint" feature (New → Blueprint; point it at
> `whatsapp-bridge/render.yaml`). Using the manual steps above is fine too — you do not need both.

## For each shop client
- Their portal Settings → WhatsApp → enter this Render URL + MASTER_API_KEY
- They scan QR once → connected forever (unless they unlink from their phone)

## How many shops fit, and what it costs
- Render Starter: $7/month
- Persistent disk: $0.25/month
- Total: ~$7.25/month
- Every connected shop keeps a live connection in memory. As a rough guide (estimate — check the "Metrics" tab on Render)
  a Starter server (512 MB RAM) holds about 10 shops; when memory use gets high, upgrade the plan or add a second server.
- Share this cost across all clients (e.g. ₹100/month per client)

## For developers: the HTTP API

Every route except `/health` needs the header `x-api-key: <MASTER_API_KEY>`. `sessionId` is a shop's id (1-64 letters, numbers, `-`, `_`).
Use something hard to guess (for example the shop's UUID): the master key works for every shop's session.

| Route | What it does |
| --- | --- |
| `GET /health` | `{ ok: true }` — no key needed |
| `POST /sessions/:sessionId/start` | starts the shop's session → `{ started: true, sessionId }`, or `{ started: false, message: "already running" }` |
| `GET /sessions/:sessionId/status` | `{ connected: true, sessionId, phone }` (`phone` = the linked WhatsApp number, digits only), or `{ connected: false, qr: "<PNG data URL>" }` while waiting for the scan, or `{ connected: false, qr: null, loading: true }`, or `{ connected: false, noSession: true }` |
| `DELETE /sessions/:sessionId` | logs the shop's WhatsApp out and deletes the session → `{ deleted: true }` |
| `POST /messages/send` | body `{ "sessionId": "…", "phone": "9876543210", "message": "Hello" }` → `{ success: true }`. A 10-digit number gets `91` (India) added; otherwise include the country code. Errors: 400 bad input, 404 no session, 503 not connected, 500 other |
| `GET /sessions` | `{ sessions: [ids of running sessions] }` |

## Good to know

- This uses WhatsApp Web through an unofficial library. It is free, but WhatsApp does not officially support it: shops should use it
  only for messages to their own customers (bills, order updates), never for bulk or promotional messages — numbers that spam can be blocked.
- Run it on one Render service only (not several copies), because a WhatsApp number can only be connected in one place at a time.
