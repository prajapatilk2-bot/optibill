# OptiBill Companion (Android)

A tiny app for the **shop owner's own Android phone**. When a customer pays the shop by UPI, PhonePe / Google Pay / Paytm / the bank app show a
"money received" notification on that phone. This app reads that notification and tells OptiBill the amount; OptiBill matches it to a waiting
advance-payment request and marks it `shop_verified` (the new-bill screen then says "✅ ₹500 auto-detected from PhonePe notification").

It never touches a bill: the payment only becomes part of a bill when the shop saves the bill.

## Build the APK
**Easiest: GitHub Actions.** Push (or open the repository's *Actions* tab → *Build OptiBill Companion APK* → *Run workflow*), wait for the green tick, open the run and download the **OptiBillCompanion** artifact (it contains `OptiBillCompanion.apk`, a debug-signed APK that installs on any phone; kept 30 days).

Or build it yourself. No Play Store is needed. Needs JDK 17 and the Android SDK (platform 34).

1. Open this folder (`android/OptiBillCompanion`) in **Android Studio** and choose *Build → Build APK(s)*, or run `gradle :app:assembleRelease`
   (generate a wrapper first with `gradle wrapper` if you like).
2. An unsigned release APK must be signed before it installs; the quickest is `gradle :app:assembleDebug` →
   `app/build/outputs/apk/debug/app-debug.apk` (signed with the debug key, fine for installing on your own phone). Rename it `OptiBillCompanion.apk`.

## Set up on the shop phone (once)
1. Copy the APK to the phone, open it, and allow "Install unknown apps" for the file manager / browser.
2. Open **OptiBill Companion**, enter your OptiBill address (`https://…`), your OptiBill username and password, tap **Sign in**
   (same checks and lock-outs as the website; a password change signs the phone out). The account must be allowed to create bills.
3. Tap **Grant Notification Permission** and switch on *OptiBill Companion*. On Android 13+ a sideloaded app is first blocked: open
   *Settings → Apps → OptiBill Companion → ⋮ → Allow restricted settings*, then grant it again.
4. The screen shows **🟢 Listening for payments**. Done. Keep battery optimisation off for the app if your phone kills background apps.

## What it sends, and what it ignores
- Only notifications from UPI / bank apps (the package list is in `PaymentNotificationListener.kt`) that say money was **received / credited / "paid you"**.
- Ignored: payments you made, failures, requests, cashback / offer messages, anything without a received-amount.
- Sent to `POST /api/shop/payment-notification`: the amount, the app, the first 200 characters of the text and the time. Nothing else on the phone is read or sent.

## Limits (be aware)
- It only sees what the notification says. If two waiting requests have the same amount, OptiBill does NOT guess: it shows a bell message and the shop confirms.
- A request is matched only if the notification came after it was sent and within 30 minutes, and the amount is exactly equal.
- Android may hide a notification (Do Not Disturb silences sound, not the notification) or an app may change its wording; the shop's own **✅ I checked my UPI app — Confirm** button always remains.
- Anyone who can post a fake "received ₹500" notification on the shop's phone could trigger a match, so keep the phone secured. The token can only report notifications; it cannot open the OptiBill website.
