import { getShop } from "@/lib/shop";
import ForgotForm from "./ForgotForm";

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const shop = await getShop();
  return <ForgotForm shopName={shop.shopName} logo={shop.logo} />;
}
