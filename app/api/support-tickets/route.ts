import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/db";
import { HttpError, handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { readBody, ticketSchema } from "@/lib/schemas";
import { parseImageDataUrl, MAX_SCREENSHOT_CHARS } from "@/lib/imageInput";
import { forwardTicket, newTicketCode } from "@/lib/supportTicket";
import { parseEmail } from "@/lib/users";

export const dynamic = "force-dynamic";

const LIST = { id: true, ticketCode: true, issueType: true, description: true, status: true, createdAt: true, updatedAt: true, resolvedAt: true, syncedAt: true } as const;

// Any signed-in user may report an issue; an owner sees all of the shop's tickets, everyone else their own.
export const GET = handle(async () => {
  const user = await requireUser();
  const rows = await prisma.supportTicket.findMany({
    where: user.role === "SUPER_ADMIN" || user.role === "MASTER_ADMIN" ? {} : { userId: user.id },
    select: LIST,
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return ok(rows);
});

// Creates the ticket here, then sends a copy to the vendor's master panel in the background (the ticket is saved either way).
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = await readBody(req, ticketSchema);
  rateLimit(req, "support-ticket", 5, 60 * 60_000, user.id); // 5 tickets an hour (a request that fails validation does not count)
  const description = String(body.description).trim();
  if (!description) throw new HttpError(400, "Describe the problem");
  const contactEmail = body.contactEmail ? parseEmail(body.contactEmail) : null;
  const screenshotUrl = parseImageDataUrl(body.screenshot, "Screenshot", MAX_SCREENSHOT_CHARS);
  const code = await newTicketCode();
  const ticket = await prisma.supportTicket.create({
    data: { ticketCode: code, userId: user.id, issueType: String(body.issueType), description, contactEmail, screenshotUrl },
  });
  waitUntil(forwardTicket(ticket).then(() => {}));
  return ok({ id: ticket.id, ticketCode: ticket.ticketCode, status: ticket.status, createdAt: ticket.createdAt }, 201);
});
