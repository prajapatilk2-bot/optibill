import { cleanText } from "@/lib/textSafe";
import { prisma } from "@/lib/db";
import { activeStock } from "@/lib/categoryDelete";
import { sendWhatsAppDetailed } from "@/lib/whatsappServer";
import type { StockChange } from "@/lib/billStock";

// Low-stock alerts. The "product" here is a stock line (a category, or one of its sub-categories); its alert level is
// `lowStockAlert`. A level of 0 switches the WhatsApp alert off for that line.

export type AlertLevel = "OUT" | "LOW";

/** Stock lines at or below their alert level (alert level above 0), emptiest first. Used by the dashboard and the alerts API. */
export async function lowStockItems() {
  const lines = await prisma.stockItem.findMany({
    where: { lowStockAlert: { gt: 0 }, ...activeStock },
    include: { category: { select: { name: true } }, subCategory: { select: { name: true } } },
  });
  return lines
    .filter((l) => l.currentStock <= l.lowStockAlert)
    .sort((a, b) => a.currentStock - b.currentStock || a.productName.localeCompare(b.productName))
    .map((l) => ({
      id: l.id,
      name: l.productName,
      category: l.category.name,
      subCategory: l.subCategory?.name ?? null,
      group: l.subCategory ? `${l.category.name} · ${l.subCategory.name}` : l.category.name,
      quantity: l.currentStock,
      minimumStock: l.lowStockAlert,
      unit: "units",
      status: (l.currentStock <= 0 ? "OUT" : "LOW") as AlertLevel,
    }));
}

/**
 * WhatsApps the owner when a stock line has reached its alert level. Pass `previousStock` so it only fires when the level is
 * newly reached (or the line newly runs out) — not again for every later sale. Never throws: stock changes and billing must
 * not depend on WhatsApp. The message goes to the owner's phone (or the shop's phone when no owner phone is saved).
 */
export async function checkLowStockAlert(stockItemId: number, previousStock?: number): Promise<void> {
  try {
    const line = await prisma.stockItem.findUnique({
      where: { id: stockItemId },
      include: { category: { select: { name: true } }, subCategory: { select: { name: true } } },
    });
    if (!line || line.lowStockAlert <= 0) return; // alerts are off for this line
    if (line.currentStock > line.lowStockAlert) return;
    if (previousStock !== undefined) {
      const wasOk = previousStock > line.lowStockAlert;
      const newlyOut = line.currentStock <= 0 && previousStock > 0;
      if (!wasOk && !newlyOut) return; // already below the level before: the owner has been told
    }

    const settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });
    if (!settings?.lowStockAlerts) return;
    const phone = settings.ownerPhone || settings.phone;
    if (!phone) return;

    const out = line.currentStock <= 0;
    const group = line.subCategory ? `${line.category.name} › ${line.subCategory.name}` : line.category.name;
    const message =
      `${out ? "🚨 OUT OF STOCK" : "⚠️ LOW STOCK"} Alert!\n\n` +
      `Product: ${cleanText(line.productName)} (${cleanText(group)})\n` +
      `Current Stock: ${line.currentStock} units\n` +
      `Alert Level: ${line.lowStockAlert} units\n\n` +
      `Please reorder or replenish stock.\n\n` +
      `- ${settings.shopName || "OptiBill"}`;
    const r = await sendWhatsAppDetailed(phone, message);
    if (!r.ok) console.warn(`Stock alert for "${line.productName}" not sent: ${r.error}`);
  } catch (err) {
    console.error("Stock alert error:", err); // silent: don't break billing if WhatsApp is down
  }
}

/** After a sale: check every stock line it moved. */
export async function checkMultipleLowStockAlerts(changes: StockChange[]): Promise<void> {
  for (const c of changes) {
    if (c.next < c.previous) await checkLowStockAlert(c.stockItemId, c.previous); // only a drop can reach the level
  }
}
