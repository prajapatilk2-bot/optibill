// OptiBill WhatsApp bridge — runs on the shop PC (NOT on Vercel).
// A tiny HTTP server in front of WhatsApp Web, so the Optibill portal can send WhatsApp messages
// from the shop's own WhatsApp number.

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const qrcode = require("qrcode");
const { Client, LocalAuth } = require("whatsapp-web.js");

const API_KEY = process.env.API_KEY;
const PORT = process.env.PORT || 3001;

// Without a real key every request would look "authorized" (undefined === undefined), so refuse to start.
if (!API_KEY || API_KEY === "change-this-to-any-secret-word") {
  console.error('API_KEY is missing. Open the ".env" file and set API_KEY to a secret word of your choice (see README).');
  process.exit(1);
}

// ---------------------------------------------------------------- WhatsApp client
let currentQrCode = null; // base64 PNG data URL of the QR code waiting to be scanned
let isConnected = false;
let connectedPhone = null;

const client = new Client({
  authStrategy: new LocalAuth(), // saves the login in .wwebjs_auth, so the QR is only needed once
  puppeteer: { headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] },
});

client.on("qr", async (qr) => {
  try {
    currentQrCode = await qrcode.toDataURL(qr);
    console.log("QR ready — scan in portal");
  } catch (err) {
    console.error("Could not create the QR image:", err.message);
  }
});

client.on("ready", () => {
  isConnected = true;
  connectedPhone = client.info.wid.user;
  currentQrCode = null;
  console.log(`WhatsApp connected! Phone: ${connectedPhone}`);
});

client.on("disconnected", () => {
  isConnected = false;
  connectedPhone = null;
  console.log("WhatsApp disconnected");
});

client.on("auth_failure", () => {
  console.log("Auth failed, delete .wwebjs_auth folder and restart");
});

// ---------------------------------------------------------------- HTTP API
const app = express();
app.use(cors());
app.use(express.json());

// No login needed to check that the bridge is alive
app.get("/health", (req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Everything below needs the secret key in the "x-api-key" header
app.use((req, res, next) => {
  if (req.headers["x-api-key"] !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
});

app.get("/status", (req, res) => {
  res.json({ connected: isConnected, phone: connectedPhone });
});

app.get("/qr", (req, res) => {
  if (isConnected) return res.json({ connected: true, qr: null });
  if (currentQrCode) return res.json({ connected: false, qr: currentQrCode });
  res.json({ connected: false, qr: null, loading: true }); // WhatsApp Web is still starting up
});

app.post("/send", async (req, res) => {
  const body = req.body || {};

  // Phone: digits only, with the country code (e.g. 919876543210). Spaces, dashes and "+" are ignored.
  if (typeof body.phone !== "string") {
    return res.status(400).json({ error: "phone must be a string of 10-15 digits" });
  }
  const phone = body.phone.replace(/[\s\-+]/g, "");
  if (!/^\d{10,15}$/.test(phone)) {
    return res.status(400).json({ error: "phone must be a string of 10-15 digits" });
  }
  if (typeof body.message !== "string" || body.message.trim() === "") {
    return res.status(400).json({ error: "message is required" });
  }
  if (!isConnected) {
    return res.status(503).json({ error: "WhatsApp not connected" });
  }

  try {
    await client.sendMessage(`${phone}@c.us`, body.message);
    res.json({ success: true, phone });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`OptiBill WhatsApp bridge listening on port ${PORT}`);
  client.initialize().catch((err) => console.error("Could not start WhatsApp:", err.message));
});

// ---------------------------------------------------------------- graceful shutdown
async function shutdown() {
  try {
    await client.destroy();
  } catch (_) {
    /* already stopped */
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
