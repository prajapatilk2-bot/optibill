// Labels and colours for support ticket statuses (master panel).
export const STATUS_LABEL: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In Progress", RESOLVED: "Resolved" };
export const STATUS_TONE: Record<string, string> = { OPEN: "bg-amber-100 text-amber-800", IN_PROGRESS: "bg-blue-100 text-blue-800", RESOLVED: "bg-green-100 text-green-800" };
export interface TicketRow {
  id: string;
  clientId: string;
  ticketCode: string;
  shopName: string;
  issueType: string;
  description: string;
  status: string;
  createdAt: string;
  contactEmail: string | null;
}
