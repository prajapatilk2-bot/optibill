"use client";

import { useEffect, useState } from "react";

/**
 * Yellow banner: "Your subscription expires in X days." Dismissing hides it for this login only — `loginKey` changes with every
 * login, so it comes back next time. (Kept in sessionStorage, so it also resets when the tab is closed.)
 */
export default function SubscriptionWarningBanner({ daysLeft, loginKey, whatsappUrl }: { daysLeft: number; loginKey: string; whatsappUrl: string | null }) {
  const storageKey = `optibill-sub-warning-${loginKey}`;
  const [hidden, setHidden] = useState(true); // hidden until we know it wasn't dismissed (no flash on every page)

  useEffect(() => {
    try {
      setHidden(sessionStorage.getItem(storageKey) === "1");
    } catch {
      setHidden(false);
    }
  }, [storageKey]);

  if (hidden) return null;
  return (
    <div role="alert" className="no-print mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-900">
      <span className="min-w-0 flex-1 font-medium">
        ⚠️ Your subscription {daysLeft <= 1 ? "expires today or tomorrow" : `expires in ${daysLeft} days`}. Contact vendor to renew.
      </span>
      {whatsappUrl && (
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn min-h-[36px] bg-green-600 px-3 text-white hover:bg-green-700">
          WhatsApp to Renew
        </a>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="h-9 w-9 rounded-md text-yellow-800 hover:bg-yellow-100"
        onClick={() => {
          try {
            sessionStorage.setItem(storageKey, "1");
          } catch {}
          setHidden(true);
        }}
      >
        ✕
      </button>
    </div>
  );
}
