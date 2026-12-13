"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { useToast } from "@/components/Toast";
import { describeBenefit, durationLabel, mobileKey, type Benefit, type DurationUnit } from "@/lib/benefits";

interface Plan {
  id: number;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  price: number;
  maxUses: number | null;
  benefits: Benefit[];
}

interface Owned {
  id: number;
  planName: string;
  endsAt: string;
  maxUses: number | null;
  usesLeft: number | null;
  benefits: Benefit[];
}

/** What the bill form needs to know about the membership chosen on this bill. */
export interface MemberSelection {
  kind: "sell" | "use";
  planId?: number;
  membershipId?: number;
  name: string;
  /** the membership fee (selling only; 0 when using one the customer already has) */
  price: number;
  benefits: Benefit[];
  /** set once the customer's OTP was entered correctly; the benefits only apply (and the server only accepts them) after this */
  verified: { challengeId: number; token: string } | null;
}

interface Props {
  /** the customer's mobile number as typed on the bill */
  mobile: string;
  onChange: (sel: MemberSelection | null) => void;
}

/**
 * Billing: sell a membership, or let a returning member use theirs. Nothing is discounted by clicking: the customer must read out
 * the OTP that is WhatsApped to their number, every time. (The server checks that again when the bill is saved.)
 */
export default function MembershipPanel({ mobile, onChange }: Props) {
  const toast = useToast();
  const key = mobileKey(mobile);
  const ready = key.length >= 10;
  const { data: plans } = useSWR<Plan[]>("/api/memberships/plans?active=1");
  const { data: owned } = useSWR<Owned[]>(ready ? `/api/memberships/lookup?mobile=${encodeURIComponent(mobile)}` : null);

  const [choice, setChoice] = useState<{ kind: "sell" | "use"; id: number } | null>(null);
  const [challengeId, setChallengeId] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [verified, setVerified] = useState<{ challengeId: number; token: string } | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [, tick] = useState(0);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const chosenPlan = choice?.kind === "sell" ? plans?.find((p) => p.id === choice.id) : undefined;
  const chosenOwned = choice?.kind === "use" ? owned?.find((m) => m.id === choice.id) : undefined;

  // a different number, or a different choice: the old OTP means nothing any more
  const resetOtp = () => {
    setChallengeId(null);
    setCode("");
    setVerified(null);
    setResendAt(0);
  };
  useEffect(() => {
    setChoice(null);
    resetOtp();
  }, [key]);
  const choose = (c: { kind: "sell" | "use"; id: number } | null) => {
    setChoice(c);
    resetOtp();
  };

  // tell the bill form what is selected
  useEffect(() => {
    if (chosenPlan) onChangeRef.current({ kind: "sell", planId: chosenPlan.id, name: chosenPlan.name, price: chosenPlan.price, benefits: chosenPlan.benefits, verified });
    else if (chosenOwned) onChangeRef.current({ kind: "use", membershipId: chosenOwned.id, name: chosenOwned.planName, price: 0, benefits: chosenOwned.benefits, verified });
    else onChangeRef.current(null);
  }, [chosenPlan, chosenOwned, verified]);
  // leaving the bill form must not leave a membership behind
  useEffect(() => () => onChangeRef.current(null), []);

  // seconds until a new code may be asked for
  const waitSec = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
  useEffect(() => {
    if (waitSec <= 0) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [waitSec > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sendOtp() {
    if (!choice) return;
    setBusy("send");
    try {
      const r = await api<{ challengeId: number; expiresInSec: number; resendInSec: number; reused: boolean }>("/api/memberships/otp/send", {
        method: "POST",
        json: { mobile, ...(choice.kind === "use" ? { membershipId: choice.id } : { planId: choice.id }) },
      });
      setChallengeId(r.challengeId);
      setCode("");
      setResendAt(Date.now() + r.resendInSec * 1000);
      toast.success(r.reused ? "The code sent a moment ago is still valid" : "OTP sent to the customer on WhatsApp");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function verifyOtp() {
    if (challengeId == null) return;
    setBusy("verify");
    try {
      const r = await api<{ token: string }>("/api/memberships/otp/verify", { method: "POST", json: { challengeId, mobile, code: code.trim() } });
      setVerified({ challengeId, token: r.token });
      toast.success("OTP verified ✓ — benefits applied");
    } catch (e) {
      toast.error((e as Error).message);
      setCode("");
    } finally {
      setBusy(null);
    }
  }

  const hasPlans = !!plans && plans.length > 0;
  const hasOwned = !!owned && owned.length > 0;
  if (!hasPlans && !hasOwned && !ready) return null; // nothing to sell and nobody to look up: stay out of the way

  return (
    <section className="card mb-3 border-purple-100 bg-purple-50/40 p-3" aria-label="Membership">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-purple-800">🎟️ Membership</h2>

      {!ready ? (
        <p className="text-xs text-gray-500">Enter the customer's 10-digit mobile number above to sell a membership or use one they already have.</p>
      ) : (
        <>
          {hasOwned && (
            <div className="mb-3">
              <p className="mb-1 text-xs font-semibold text-gray-700">This customer is a member</p>
              <ul className="space-y-2">
                {owned!.map((m) => {
                  const on = choice?.kind === "use" && choice.id === m.id;
                  return (
                    <li key={m.id} className={`rounded-lg border bg-white p-2.5 ${on ? "border-purple-500 ring-1 ring-purple-300" : "border-purple-100"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{m.planName}</p>
                          <p className="text-xs text-gray-500">
                            Valid till {formatDate(m.endsAt)}
                            {m.usesLeft != null ? ` · ${m.usesLeft} visit${m.usesLeft === 1 ? "" : "s"} left` : ""}
                          </p>
                        </div>
                        <button type="button" className={on ? "btn-secondary" : "btn-primary"} onClick={() => choose(on ? null : { kind: "use", id: m.id })}>
                          {on ? "Don't use" : "Use membership"}
                        </button>
                      </div>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-gray-700">
                        {m.benefits.map((b, i) => <li key={i}>{describeBenefit(b, formatMoney)}</li>)}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {hasPlans && (
            <div>
              <p className="mb-1 text-xs font-semibold text-gray-700">{hasOwned ? "Or sell another membership" : "Sell a membership"} <span className="font-normal text-gray-500">— suggest it to the customer; click only if they agree</span></p>
              <div className="flex flex-wrap gap-2">
                {plans!.map((p) => {
                  const on = choice?.kind === "sell" && choice.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => choose(on ? null : { kind: "sell", id: p.id })}
                      className={`rounded-lg border px-3 py-1.5 text-left text-sm transition ${on ? "border-purple-600 bg-purple-600 text-white" : "border-purple-200 bg-white text-purple-900 hover:border-purple-400"}`}
                    >
                      <span className="font-semibold">{p.name}</span>
                      <span className={`ml-2 text-xs ${on ? "text-purple-100" : "text-purple-600"}`}>{formatMoney(p.price)} · {durationLabel(p.durationValue, p.durationUnit)}</span>
                    </button>
                  );
                })}
              </div>
              {chosenPlan && (
                <div className="mt-2 rounded-lg border border-purple-100 bg-white p-2.5 text-xs text-gray-700">
                  {chosenPlan.description && <p className="mb-1 text-gray-500">{chosenPlan.description}</p>}
                  <p className="mb-0.5 font-semibold text-gray-800">
                    {formatMoney(chosenPlan.price)} for {durationLabel(chosenPlan.durationValue, chosenPlan.durationUnit)}
                    {chosenPlan.maxUses != null ? ` · ${chosenPlan.maxUses} visit${chosenPlan.maxUses === 1 ? "" : "s"}` : ""} — added to this bill
                  </p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {chosenPlan.benefits.map((b, i) => <li key={i}>{describeBenefit(b, formatMoney)}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}

          {choice && (chosenPlan || chosenOwned) && (
            <div className="mt-3 rounded-lg border border-gray-200 bg-white p-2.5">
              {verified ? (
                <p className="text-sm font-semibold text-green-700">✓ Customer verified — membership benefits are applied to this bill.</p>
              ) : (
                <>
                  <p className="mb-2 text-xs text-gray-600">
                    {choice.kind === "use"
                      ? "To use the benefits, the customer must confirm with an OTP sent to their WhatsApp."
                      : "Selling only adds the fee. To also give the benefits on THIS bill, the customer confirms with an OTP sent to their WhatsApp (optional)."}
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <button type="button" className="btn-primary" disabled={busy !== null || (challengeId != null && waitSec > 0)} onClick={sendOtp}>
                      {busy === "send" ? "Sending…" : challengeId != null ? (waitSec > 0 ? `Resend in ${waitSec}s` : "Resend OTP") : "Send OTP on WhatsApp"}
                    </button>
                    {challengeId != null && (
                      <>
                        <input
                          className="input-sm w-32 text-center font-mono tracking-widest"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          placeholder="6-digit OTP"
                          aria-label="Customer's OTP"
                          value={code}
                          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          onKeyDown={(e) => { if (e.key === "Enter" && code.length === 6) { e.preventDefault(); void verifyOtp(); } }}
                        />
                        <button type="button" className="btn-primary" disabled={busy !== null || code.length !== 6} onClick={verifyOtp}>
                          {busy === "verify" ? "Checking…" : "Verify"}
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
