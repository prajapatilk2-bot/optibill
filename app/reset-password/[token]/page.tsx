import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getShop } from "@/lib/shop";
import { hashToken, isUuid } from "@/lib/resetToken";
import ResetForm from "./ResetForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reset password", robots: { index: false, follow: false } };

export default async function ResetPasswordPage({ params }: { params: { token: string } }) {
  const shop = await getShop();
  // Validate the link up front: it must exist, be unused and not expired
  const row = isUuid(params.token)
    ? await prisma.passwordResetToken.findUnique({ where: { token: hashToken(params.token) }, include: { user: { select: { isActive: true, name: true } } } })
    : null;
  const valid = !!row && !row.usedAt && row.expiresAt > new Date() && row.user.isActive;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 to-white px-4">
      <div className="card w-full max-w-sm p-6 sm:p-8">
        <div className="mb-5 text-center">
          {shop.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt="" className="mx-auto max-h-16 max-w-[160px] object-contain" />
          ) : (
            <div className="text-4xl">👓</div>
          )}
          <h1 className="mt-2 text-xl font-bold text-indigo-700">{shop.shopName}</h1>
        </div>
        {valid ? (
          <ResetForm token={params.token} name={row!.user.name} />
        ) : (
          <div className="space-y-4 text-center">
            <div className="text-4xl">⏰</div>
            <p className="font-semibold text-gray-900">Link expired or invalid. Request a new one.</p>
            <p className="text-sm text-gray-600">Links work once and expire after 1 hour. Please request a new one.</p>
            <Link href="/forgot-password" className="btn-primary w-full">Request a new link</Link>
            <Link href="/login" className="block text-sm font-medium text-indigo-600 hover:underline">Back to login</Link>
          </div>
        )}
      </div>
    </main>
  );
}
