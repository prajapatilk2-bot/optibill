import NProgress from "nprogress";

// Instant feedback for every button that saves something.
//
// A click is remembered for a moment; when the app then sends a changing request (POST / PUT / PATCH / DELETE through api()),
// that button is marked `data-loading` right away (CSS in globals.css shows a spinner, and the guard below ignores further
// clicks on it, so nothing is submitted twice) until the request ends. A thin progress bar at the top runs meanwhile.
// This needs no change in the individual screens: any button whose click makes an API call gets it.

NProgress.configure({ showSpinner: false, speed: 300, trickleSpeed: 200, minimum: 0.15 });

const TRIGGER_WINDOW_MS = 600; // an API call this soon after a click belongs to that click
let trigger: { el: HTMLElement; at: number } | null = null;
const busyCount = new WeakMap<HTMLElement, number>();
let running = 0;

const BUTTONISH = "button, [role='button'], input[type='submit'], input[type='button'], a.btn, a.btn-primary, a.btn-secondary, a.btn-danger";

/** Remember what was clicked / submitted. Called by ActionFeedback's listeners. */
export function noteTrigger(el: Element | null | undefined) {
  const b = el?.closest?.(BUTTONISH) as HTMLElement | null | undefined;
  if (b && !b.closest("[data-repeat]")) trigger = { el: b, at: performance.now() }; // data-repeat: buttons meant to be tapped quickly (+/- stock)
}

/** Click guard: a button that is already working ignores clicks (returns true = swallow the click). */
export const isWorking = (el: Element | null) => !!(el?.closest?.("[data-loading='true']"));

/** Called when a changing API request starts; returns the function to call when it ends. */
export function beginAction(method: string | undefined): () => void {
  const m = (method ?? "GET").toUpperCase();
  if (typeof document === "undefined" || m === "GET" || m === "HEAD") return () => {};
  const el = trigger && performance.now() - trigger.at < TRIGGER_WINDOW_MS && trigger.el.isConnected ? trigger.el : null;
  if (el) {
    busyCount.set(el, (busyCount.get(el) ?? 0) + 1);
    el.setAttribute("data-loading", "true");
    el.setAttribute("aria-busy", "true");
  }
  if (running++ === 0) NProgress.start();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (el) {
      const n = (busyCount.get(el) ?? 1) - 1;
      busyCount.set(el, n);
      if (n <= 0) {
        el.removeAttribute("data-loading");
        el.removeAttribute("aria-busy");
      }
    }
    if (--running <= 0) {
      running = 0;
      NProgress.done();
    }
  };
}

export const startNavigation = () => NProgress.start();
export const finishNavigation = () => {
  if (running === 0) NProgress.done();
};
