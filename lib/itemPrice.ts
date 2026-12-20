// How one bill line's price reads when it is shown or printed (screen, receipt, PDF). DISPLAY ONLY: every total on the bill comes from
// price x quantity - discount in the database, never from here.
//
//   normal line                       -> rate "₹500.00"   amount "₹500.00"
//   free line, worth shown (listPrice) -> rate "₹1,200.00" (struck through where it can be) amount "Complimentary"
//   free line, no worth                -> rate "₹0.00"     amount "Complimentary"
//   price hidden, free                 -> rate ""          amount "Complimentary"
//   price hidden, but part of the bill -> rate ""          amount "Included"   (so the printed lines still add up to the total with it)
export interface PriceLine {
  price: number;
  quantity: number;
  total: number;
  hidePrice?: boolean | null;
  listPrice?: number | null;
}

export function itemPriceView(it: PriceLine, money: (n: number) => string): { rate: string; amount: string; struckRate: boolean } {
  const plain = { rate: money(it.price), amount: money(it.total), struckRate: false };
  const worth = it.listPrice != null && it.listPrice > 0 && it.price === 0 && it.total === 0 ? it.listPrice : null;
  if (!it.hidePrice && worth == null) return plain; // an ordinary line (or a ₹0 line nobody flagged): shown exactly as before
  if (it.hidePrice) return { rate: "", amount: it.total === 0 ? "Complimentary" : "Included", struckRate: false };
  return { rate: money(worth as number), amount: "Complimentary", struckRate: true };
}
