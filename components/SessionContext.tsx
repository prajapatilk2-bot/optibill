"use client";

import { createContext, useContext } from "react";
import type { SessionUser } from "@/lib/session-types";
import type { ShopInfo } from "@/lib/types";

const Ctx = createContext<{ user: SessionUser; shop: ShopInfo } | null>(null);

export function SessionProvider({ user, shop, children }: { user: SessionUser; shop: ShopInfo; children: React.ReactNode }) {
  return <Ctx.Provider value={{ user, shop }}>{children}</Ctx.Provider>;
}

function useCtx() {
  const v = useContext(Ctx);
  if (!v) throw new Error("SessionProvider is missing");
  return v;
}

/** The logged-in user (role, branch…) */
export const useUser = () => useCtx().user;
/** Shop profile + delivery settings */
export const useShop = () => useCtx().shop;
