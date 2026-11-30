import { getShop } from "@/lib/shop";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const shop = await getShop();
  return <LoginForm shopName={shop.shopName} tagline={shop.tagline} logo={shop.logo} />;
}
