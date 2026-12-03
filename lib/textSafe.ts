// Text typed by people (customer names, addresses, shop names) is cleaned before it is put into a message or a document built as text.

/**
 * For WhatsApp messages: no HTML characters (< > are removed, & " ' are left readable but never form markup), no control characters or
 * line breaks (one line), and no WhatsApp formatting marks (* ~ `) that would turn a name into bold / strike-through text.
 */
export function cleanText(v: unknown, max = 120): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ") // control and invisible direction characters
    .replace(/[<>]/g, "")
    .replace(/[*~`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Escapes text for HTML (emails, any generated HTML). */
export function escapeHtml(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
