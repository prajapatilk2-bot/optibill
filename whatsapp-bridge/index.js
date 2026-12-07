// OptiBill WhatsApp Server — runs in the cloud (Render), NOT on Vercel.
// One server, many shops: every shop is a "session" (its own WhatsApp number), identified by a sessionId.
//
// Built on wa-multi-session v4 (a `Whatsapp` instance + a storage adapter). Logins are saved in SQLite inside
// CREDENTIALS_DIR (default ./wa_credentials), so shops only scan the QR code once, even after a restart or redeploy.

require("dotenv").config();
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const qrcode = require("qrcode");
const { Whatsapp, SQLiteAdapter } = require("wa-multi-session");

const MASTER_API_KEY = process.env.MASTER_API_KEY;
const PORT = process.env.PORT || 3001;
// Where WhatsApp logins are stored. On Render this must be the mounted persistent disk (see render.yaml), so on Render
// it defaults to the disk's mount path even if CREDENTIALS_DIR was not set. Locally it is ./wa_credentials.
const CREDENTIALS_DIR = path.resolve(
  process.env.CREDENTIALS_DIR || (process.env.RENDER ? "/opt/render/project/src/wa_credentials" : "wa_credentials")
);

// Without a real key every request could look "authorized", so refuse to start.
if (!MASTER_API_KEY || MASTER_API_KEY === "change-this-to-a-long-secret-key" || MASTER_API_KEY.length < 12) {
  console.error(
    "MASTER_API_KEY is missing, still the placeholder, or too short (use at least 12 characters). " +
      "Set it in the .env file (or in Render → Environment) and start again."
  );
  process.exit(1);
}

// ---------------------------------------------------------------- WhatsApp (multi-session)
const adapter = new SQLiteAdapter({ databasePath: path.join(CREDENTIALS_DIR, "database.db") });
// ---- recent INCOMING text messages, kept in memory only (never logged, never sent anywhere by this server): sessionId -> [{ id, from, name, text, at }]
// OptiBill asks for them (GET /sessions/:id/incoming?from=<numbers>) and only gets the ones from the numbers it names.
const incoming = new Map();
const KEEP_MS = 2 * 60 * 60 * 1000;
const KEEP_MAX = 300;

// ---- payment receipt detection (PhonePe / GPay / bank alerts -> auto-confirm pending payment)
// These patterns match UPI payment receipt messages that banks and payment apps send via WhatsApp.
// All major Indian payment apps and banks use one of these formats.
const PAYMENT_PATTERNS = [
  // PhonePe: "You received ₹500 from John Doe"
  /(?:you\s+)?received\s+(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/i,
  // GPay / many banks: "Payment of ₹500 received"
  /payment\s+of\s+(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+received/i,
  // Generic: "₹500 received" / "Rs.500 credited" / "INR 500 credited"
  /(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:received|credited)/i,
  // Bank SMS forwarded: "credited to your a/c ... INR 500" or "credit of INR 500"
  /credit(?:ed)?\s+(?:of\s+)?(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/i,
  // Axis / ICICI: "INR 500.00 credited"
  /(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/i,  // broad fallback — only reached after the verb guards above fail
];

/** Extract payment amount from a WhatsApp message text. Returns null if not a payment receipt. */
function extractPaymentAmount(text) {
  // Quick rejection: must contain at least one payment verb
  if (!/received|credited|credit|payment/i.test(text)) return null;
  for (const pattern of PAYMENT_PATTERNS) {
    const m = text.match(pattern);
    if (m) {
      const amount = parseFloat(m[1].replace(/,/g, ""));
      if (amount > 0 && amount < 1_000_000) return amount; // sanity: 1 paisa to 10 lakh
    }
  }
  return null;
}

// Callback to OptiBill when a payment receipt message arrives. Fire-and-forget: never throws, never retries.
const CALLBACK_URL = (process.env.OPTIBILL_CALLBACK_URL || "").trim();
const CALLBACK_SECRET = (process.env.OPTIBILL_CALLBACK_SECRET || "").trim();

function pushPaymentDetected(sessionId, from, name, text, amount, at) {
  if (!CALLBACK_URL || !CALLBACK_SECRET) return; // not configured — that is fine
  try {
    const body = JSON.stringify({ sessionId, from, name: name || null, text, amount, at });
    // HMAC-SHA256 so OptiBill can verify the call came from this bridge
    const sig = crypto.createHmac("sha256", CALLBACK_SECRET).update(body).digest("hex");
    fetch(CALLBACK_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-optibill-signature": `sha256=${sig}` },
      body,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {}); // ignore network errors — OptiBill will confirm on next poll otherwise
  } catch {
    /* never throw from here */
  }
}

function rememberIncoming(msg) {
  try {
    if (!msg || !msg.key || msg.key.fromMe) return;
    const jid = String(msg.key.remoteJidAlt || msg.key.remoteJid || "");
    if (!/@s\.whatsapp\.net$/.test(jid)) return; // one-to-one chats with a phone number only (not groups, status, channels)
    const m = msg.message || {};
    const text = (m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || "").toString();
    if (!text) return;
    const ts = Number(msg.messageTimestamp);
    const at = ts > 0 ? (ts < 1e12 ? ts * 1000 : ts) : Date.now();
    const from = jid.replace(/\D/g, "");
    const list = incoming.get(msg.sessionId) || [];
    const now = Date.now();
    list.push({ id: String((msg.key && msg.key.id) || at), from, name: msg.pushName || null, text: text.slice(0, 1000), at });
    while (list.length > KEEP_MAX || (list.length && now - list[0].at > KEEP_MS)) list.shift();
    incoming.set(msg.sessionId, list);

    // Payment receipt detection: if a UPI app or bank just told the shop they received money, notify OptiBill.
    const amount = extractPaymentAmount(text);
    if (amount !== null) pushPaymentDetected(msg.sessionId, from, msg.pushName || null, text.slice(0, 500), amount, at);
  } catch {
    /* a message that can't be read is skipped */
  }
}

const whatsapp = new Whatsapp({
  adapter,
  onMessageReceived: rememberIncoming,
  autoLoad: false, // sessions are restored by loadSessionsFromStorage() below, so each gets its own QR tracking
  debugLevel: "silent",
});

// sessionId -> the QR code (raw text) that is waiting to be scanned. Turned into a PNG when asked for.
const qrCodes = new Map();
// sessionIds that are being started right now (stops two requests starting the same session twice)
const starting = new Set();
// sessionIds that have successfully connected at least once in this process run.
// Used to detect stale credentials: if onDisconnected fires before onConnected ever did,
// the saved credentials are expired and must be cleared so the next start forces a fresh QR.
const everConnected = new Set();

/** Starts a session and tracks its QR / connection events. */
function startTracked(sessionId) {
  return whatsapp.startSession(sessionId, {
    printQR: false,
    onQRUpdated: (qr) => {
      qrCodes.set(sessionId, qr);
      // QR is ready: the session is no longer "starting"; status will now return the QR.
      starting.delete(sessionId);
      console.log(`[${sessionId}] QR ready — scan it in the portal`);
    },
    onConnected: () => {
      qrCodes.delete(sessionId); // scanned: the QR is no longer needed
      starting.delete(sessionId);
      everConnected.add(sessionId); // mark as successfully connected
      console.log(`[${sessionId}] WhatsApp connected`);
    },
    onDisconnected: () => {
      const wasEverConnected = everConnected.has(sessionId);
      const hadQrPending = qrCodes.has(sessionId);
      qrCodes.delete(sessionId);
      starting.delete(sessionId);
      everConnected.delete(sessionId);
      console.log(`[${sessionId}] WhatsApp disconnected`);

      // If this session disconnected WITHOUT ever having connected AND without showing a QR,
      // it means the saved credentials in SQLite are stale (WhatsApp rejected them).
      // Clear those credentials immediately so the next "Start WhatsApp" generates a fresh QR
      // instead of silently failing again with the same bad credentials.
      if (!wasEverConnected && !hadQrPending) {
        setImmediate(async () => {
          try {
            // Remove from the library's internal session cache
            await whatsapp.deleteSession(sessionId);
          } catch {}
          try {
            // Wipe from SQLite so startSession() doesn't load them again
            await adapter.clearData(sessionId);
          } catch {}
          console.log(`[${sessionId}] stale credentials cleared — next start will show a fresh QR`);
        });
      }
    },
  });
}

/** On startup: bring back every shop that was connected before (no new QR needed). */
async function loadSessionsFromStorage() {
  try {
    const ids = (await adapter.listSessions()) || [];
    console.log(`Restoring ${ids.length} saved WhatsApp session(s)…`);
    for (const id of ids) {
      try {
        if (!(await whatsapp.getSessionById(id))) await startTracked(id);
      } catch (err) {
        console.error(`[${id}] could not be restored: ${err.message}`);
      }
    }
  } catch (err) {
    console.error("Could not read saved sessions:", err.message);
  }
}

// ---------------------------------------------------------------- helpers
const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isValidSessionId = (v) => typeof v === "string" && SESSION_ID.test(v);

const keyBuffer = Buffer.from(MASTER_API_KEY);
function validKey(header) {
  if (typeof header !== "string") return false;
  const given = Buffer.from(header);
  return given.length === keyBuffer.length && crypto.timingSafeEqual(given, keyBuffer);
}

// ---------------------------------------------------------------- HTTP API
const app = express();
app.use(cors());
app.use(express.json());

// No key needed: lets Render (and you) check that the server is alive.
// Also used by external uptime monitors (UptimeRobot, BetterUptime, etc.) to keep the service warm.
// Set a monitor to ping /ping every 5 minutes if you're on Render Free tier.
app.get("/health", (req, res) => res.json({ ok: true }));
app.get("/ping", (req, res) => res.json({ ok: true, ts: Date.now() }));

// Everything below needs the master key in the "x-api-key" header.
app.use((req, res, next) => {
  if (!validKey(req.headers["x-api-key"])) return res.status(401).json({ error: "Unauthorized" });
  next();
});

// Recent incoming text messages from the NUMBERS YOU NAME (?from=919876543210,917070022222&since=<ms>): nothing else is ever returned.
app.get("/sessions/:sessionId/incoming", (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) return res.status(400).json({ error: "Invalid sessionId" });
  const from = new Set(String(req.query.from || "").split(",").map((s) => s.replace(/\D/g, "")).filter((s) => s.length >= 10 && s.length <= 15));
  if (from.size === 0) return res.json({ messages: [] });
  const since = Number(req.query.since) || 0;
  const out = (incoming.get(sessionId) || []).filter((m) => from.has(m.from) && m.at > since).slice(-50);
  res.json({ messages: out });
});

// Start (or restart) a shop's WhatsApp session; the QR then appears in /status.
app.post("/sessions/:sessionId/start", async (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) return res.status(400).json({ error: "sessionId must be 1-64 letters, numbers, - or _" });
  try {
    // Read state synchronously first to avoid race conditions
    if (starting.has(sessionId)) {
      return res.json({ started: false, message: "already starting" });
    }
    if (qrCodes.has(sessionId)) {
      return res.json({ started: false, message: "qr pending" });
    }

    const session = await whatsapp.getSessionById(sessionId);
    if (session && session.status === "connected") {
      return res.json({ started: false, message: "already connected" });
    }

    // A session object exists in the library's cache but is NOT connected and NOT generating a QR.
    // This happens when loadSessionsFromStorage() restored a session that then failed to reconnect
    // (stale credentials) and left a zombie session object in the library's internal map.
    // Delete it now so startSession() starts completely fresh and generates a new QR.
    if (session) {
      try {
        await whatsapp.deleteSession(sessionId);
      } catch {}
      try {
        await adapter.clearData(sessionId);
      } catch {}
      qrCodes.delete(sessionId);
      starting.delete(sessionId);
      console.log(`[${sessionId}] cleared zombie session before fresh start`);
    }

    starting.add(sessionId);
    // Fire-and-forget: do NOT await startTracked here.
    //
    // Previously the code awaited startTracked() and then deleted from `starting`.
    // The problem: startSession() resolves when the WebSocket connects, but the QR
    // code arrives later via the onQRUpdated callback.  Deleting from `starting` on
    // resolve meant that any status poll between "socket connected" and "QR ready"
    // returned { noSession: true } (session not in cache yet + not in `starting`),
    // which caused the client UI to stop polling and never show the QR.
    //
    // Now: `starting` stays set until onQRUpdated or onConnected fires (see
    // startTracked above), so every status poll during initialization returns
    // { loading: true }, and the client keeps polling until the QR appears.
    //
    // Safety net: auto-clear after 90 s if neither callback fires (prevents the
    // flag from being stuck forever if the session errors out silently).
    const safetyTimer = setTimeout(() => starting.delete(sessionId), 90_000);
    startTracked(sessionId)
      .catch((err) => {
        console.error(`[${sessionId}] start error: ${err.message}`);
        starting.delete(sessionId);
      })
      .finally(() => clearTimeout(safetyTimer));
    res.json({ started: true, sessionId });
  } catch (error) {
    starting.delete(sessionId);
    res.status(500).json({ error: error.message });
  }
});

// Connected? Otherwise the QR to scan (as a PNG data URL), or "still starting", or "no session".
app.get("/sessions/:sessionId/status", async (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) return res.status(400).json({ error: "Invalid sessionId" });
  try {
    // Read `starting` and `qrCodes` SYNCHRONOUSLY before any await.
    // If we read them after `await getSessionById()`, a concurrent promise rejection
    // (startSession() failing) could run as a microtask during that await and clear
    // `starting` before we check it, causing a spurious { noSession: true } response
    // even though the start was just initiated.
    const isStarting = starting.has(sessionId);
    const qr = qrCodes.get(sessionId);

    const session = await whatsapp.getSessionById(sessionId);
    if (session && session.status === "connected") {
      // The number that is logged in ("919876543210:12@s.whatsapp.net" -> "919876543210"), so the shop can see which one.
      const jid = session.sock && session.sock.user && session.sock.user.id;
      const phone = typeof jid === "string" ? jid.split("@")[0].split(":")[0].replace(/\D/g, "") : "";
      return res.json({ connected: true, sessionId, phone: phone || null });
    }

    if (qr) return res.json({ connected: false, qr: await qrcode.toDataURL(qr) });

    if (session || isStarting) return res.json({ connected: false, qr: null, loading: true });
    res.json({ connected: false, noSession: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Log the shop's WhatsApp out and forget the session.
app.delete("/sessions/:sessionId", async (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) return res.status(400).json({ error: "Invalid sessionId" });
  try {
    await whatsapp.deleteSession(sessionId); // logs out and clears the login if the session is running
    await adapter.clearData(sessionId).catch(() => {}); // …and if it was only saved on disk
    qrCodes.delete(sessionId);
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Send a WhatsApp message from a shop's own number.
app.post("/messages/send", async (req, res) => {
  const body = req.body || {};
  const { sessionId, message } = body;

  if (!isValidSessionId(sessionId)) return res.status(400).json({ error: "sessionId is required" });
  if (typeof body.phone !== "string") return res.status(400).json({ error: "phone must be a string of 10-15 digits" });
  let phone = body.phone.replace(/\D/g, ""); // strip spaces, dashes, + …
  if (!/^\d{10,15}$/.test(phone)) return res.status(400).json({ error: "phone must be a string of 10-15 digits" });
  if (typeof message !== "string" || message.trim() === "") return res.status(400).json({ error: "message is required" });
  if (message.length > 4000) return res.status(400).json({ error: "message is too long (4000 characters at most)" });

  if (phone.length === 10) phone = "91" + phone; // a bare 10-digit number is an Indian mobile
  const to = `${phone}@s.whatsapp.net`;

  try {
    const session = await whatsapp.getSessionById(sessionId);
    if (!session) return res.status(404).json({ error: "No WhatsApp session for this shop. Start it first and scan the QR." });
    if (session.status !== "connected") return res.status(503).json({ error: "WhatsApp not connected" });
    await whatsapp.sendText({ sessionId, to, text: message });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Every session that is currently running.
app.get("/sessions", async (req, res) => {
  try {
    res.json({ sessions: await whatsapp.getSessionsIds() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Bad JSON in a request body -> a clean JSON error instead of an HTML page
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

// One shop's WhatsApp error must never take every other shop offline.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled error:", reason && reason.message ? reason.message : reason);
});

const server = app.listen(PORT, () => {
  console.log(`OptiBill WhatsApp Server running on port ${PORT}`);
  loadSessionsFromStorage();
});

// Graceful shutdown. Sessions are NOT logged out — they reconnect from storage on the next start.
function shutdown() {
  server.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
