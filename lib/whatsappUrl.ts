import dns from "dns";
import net from "net";

// The WhatsApp server's address is typed in by an admin and then called from OUR server, so it must not be able to
// point at internal services (cloud metadata, localhost, private networks). Local/private addresses are only
// accepted in development, or when WHATSAPP_ALLOW_PRIVATE_URLS=1 is set on purpose.
export const allowPrivateUrls = () => process.env.NODE_ENV !== "production" || process.env.WHATSAPP_ALLOW_PRIVATE_URLS === "1";

/** Private / loopback / link-local / reserved IPv4 and IPv6 addresses. */
export function isPrivateIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  if (v === 6) {
    const l = ip.toLowerCase();
    // IPv4 inside IPv6 ("::ffff:127.0.0.1", which URL() rewrites to "::ffff:7f00:1")
    const dotted = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = l.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return l === "::" || l === "::1" || /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
  }
  return false;
}

/**
 * Cleans up and checks a server address typed by the admin. Returns the address without any path / trailing slash
 * (e.g. "https://optibill-whatsapp.onrender.com"), or an error message for the admin.
 */
export function parseServerUrl(raw: string): { url: string } | { error: string } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { error: "Enter a full server address, like https://optibill-whatsapp.onrender.com" };
  }
  const priv = allowPrivateUrls();
  if (u.protocol !== "https:" && !(priv && u.protocol === "http:")) return { error: "The server address must start with https://" };
  if (u.username || u.password) return { error: "Don't put a username or password in the server address" };
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!priv) {
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") && !net.isIP(host)) {
      return { error: "Enter the public address of your WhatsApp server (e.g. your Render URL)" };
    }
    if (isPrivateIp(host)) return { error: "Enter the public address of your WhatsApp server (e.g. your Render URL)" };
  }
  return { url: u.origin };
}

/** Right before calling the server: its name must not resolve to an internal address (guards against DNS tricks). */
export async function assertPublicHost(url: string): Promise<void> {
  if (allowPrivateUrls()) return;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Blocked address");
    return;
  }
  const addrs = await dns.promises.lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) throw new Error("Blocked address");
}
