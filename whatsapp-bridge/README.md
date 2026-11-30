# OptiBill WhatsApp Bridge — Setup Guide for Windows

This is a small separate program that runs on the **shop PC**. It is not part of the website on Vercel.

## First-time setup (do once)

1. Install Node.js from https://nodejs.org (click "LTS" version, install normally)
2. Right-click the whatsapp-bridge folder → "Open in Terminal" (or PowerShell)
3. Type: `npm install`  (press Enter, wait 2-3 minutes)
4. Copy ".env.example" file, rename copy to ".env"
5. Open .env in Notepad, change "change-this-to-any-secret-word" to any password you choose
   Example: `API_KEY=myshop2024`
6. Save .env file

## Running the bridge

Type: `node index.js`  (press Enter)

First time: it may take 1-2 minutes to start. Wait for "QR ready" message.
Then go to your portal → Settings → WhatsApp → scan the QR code shown there.
After scanning: terminal shows "WhatsApp connected!"

## Running in background (auto-restart, recommended)

```
npm install -g pm2
npm run background
```

After this, the bridge runs silently and restarts if it crashes.
To stop: `pm2 stop optibill-whatsapp`
To see logs: `pm2 logs optibill-whatsapp`

## Making the bridge reachable from internet (required for Vercel)

1. Download ngrok from https://ngrok.com/download (free, sign up with email)
2. Run: `ngrok http 3001`
3. You will see a URL like: https://abc123.ngrok-free.app
4. Copy that URL → paste into portal Settings → WhatsApp → Bridge URL
5. IMPORTANT: This URL changes each time you restart ngrok.
   If it changes, update it in portal settings.

## Troubleshooting

- "Session expired": delete the .wwebjs_auth folder and restart — scan QR again
- WhatsApp asks to log out: tap "Stay logged in" on your phone
- Messages not sending: check ngrok is running and URL in settings is correct
- The bridge says "API_KEY is missing" and stops: you have not changed the secret word in the .env file (step 5 above)

## For developers: the HTTP API

All routes except `/health` need the header `x-api-key: <your API_KEY>`.

| Route | What it does |
| --- | --- |
| `GET /health` | `{ ok, timestamp }` — no key needed |
| `GET /status` | `{ connected, phone }` |
| `GET /qr` | `{ connected, qr }` — `qr` is a PNG data URL while waiting to be scanned (`loading: true` while starting up) |
| `POST /send` | body `{ "phone": "919876543210", "message": "Hello" }` — the phone number must include the country code (91 for India); spaces, dashes and + are ignored |

## Good to know

- This uses WhatsApp Web (the unofficial `whatsapp-web.js` library) to send from your own number. It is free, but WhatsApp does not officially
  support it, so use it only for messages to your own customers (bills, order updates) and never for bulk or promotional messages — accounts that
  spam can be blocked by WhatsApp.
- Keep the API_KEY secret: anyone who has the ngrok URL **and** the key can send messages from your WhatsApp number.
