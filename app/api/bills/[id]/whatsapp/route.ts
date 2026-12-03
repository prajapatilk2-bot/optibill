import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { sendWhatsAppDetailed } from "@/lib/whatsappServer";
import { readBody, billWhatsappSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// "📱 Send WhatsApp" on a bill: sends the (editable) message to the (editable) number. Every role may do this for
// the bills they can see.
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await requirePermission("edit_bills", "create_bills");
  const id = parseId(params.id);
  const body = await readBody(req, billWhatsappSchema);
  const bill = await prisma.bill.findFirst({ where: { id }, select: { id: true } });
  if (!bill) throw new HttpError(404, "Bill not found");

  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!phone) throw new HttpError(400, "Enter the customer's phone number");
  if (!message) throw new HttpError(400, "Message can't be empty");
  if (message.length > 4000) throw new HttpError(400, "Message is too long (4000 characters at most)");

  const r = await sendWhatsAppDetailed(phone, message);
  if (!r.ok) throw new HttpError(r.error.startsWith("WhatsApp not set up") ? 400 : 502, r.error);
  return ok({ sent: true });
});
