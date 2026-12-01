"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import "nprogress/nprogress.css";
import { finishNavigation, isWorking, noteTrigger, startNavigation } from "@/lib/pending";

/**
 * Mounted once in the root layout. It
 *  - remembers which button was clicked / submitted (so lib/pending.ts can put it in its loading state),
 *  - ignores clicks on a button that is already working (no double submits),
 *  - shows the thin top progress bar while a page is loading after a link click,
 *  - wakes the server (/api/ping) as soon as any page opens, so the first real request is not a cold start.
 */
export default function ActionFeedback() {
  const pathname = usePathname();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (isWorking(t)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      noteTrigger(t);
      // internal link to another page: start the progress bar (the pathname effect below finishes it)
      const a = t?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (a && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !a.target && !a.hasAttribute("download")) {
        try {
          const u = new URL(a.href, window.location.href);
          if (u.origin === window.location.origin && u.pathname !== window.location.pathname) {
            startNavigation();
            window.setTimeout(finishNavigation, 10_000); // never leave the bar hanging (e.g. a link that did not navigate)
          }
        } catch {
          /* not a URL */
        }
      }
    };
    const onSubmit = (e: SubmitEvent) => noteTrigger((e.submitter as Element | null) ?? null);
    const onKey = (e: KeyboardEvent) => {
      // Enter / Space on a working button must not fire it again
      if ((e.key === "Enter" || e.key === " ") && isWorking(e.target as Element | null)) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // the new page has arrived
  useEffect(() => {
    finishNavigation();
  }, [pathname]);

  // wake the serverless functions and the database while the page is still being read
  useEffect(() => {
    fetch("/api/ping", { cache: "no-store" }).catch(() => {});
  }, []);

  return null;
}
