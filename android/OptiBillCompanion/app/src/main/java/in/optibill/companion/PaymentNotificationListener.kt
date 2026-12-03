package `in`.optibill.companion

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Reads the "money received" notifications that the shop's own UPI / bank apps show on THIS phone and reports the amount to OptiBill, which matches
 * it to a waiting payment request. It sends only: the amount, the app's package name, the notification text (first 200 characters) and the time.
 */
class PaymentNotificationListener : NotificationListenerService() {

    private val upiPackages = setOf(
        "com.phonepe.app", "com.google.android.apps.nbu.paisa.user", "net.one97.paytm", "in.org.npci.upiapp",
        "com.amazon.mShop.android.shopping", "com.dreamplug.androidapp",
        "com.sbi.lotusintouch", "com.csam.icici.bank.imobile", "com.hdfc.mobilebanking", "com.axis.mobile", "com.kotak.mahindra.kotak811",
    )

    // Only MONEY IN counts: "received ₹500", "₹500 received", "X paid you ₹500", "₹500 credited". Anything else is ignored.
    private val amount = "([\\d,]+(?:\\.\\d+)?)"
    private val cur = "(?:rs\\.?|inr|₹)\\s*"
    private val credit = listOf(
        Regex("(?:received|credited)\\s*(?:with\\s*)?$cur$amount", RegexOption.IGNORE_CASE),
        Regex("$cur$amount\\s*(?:has been\\s*)?(?:received|credited)", RegexOption.IGNORE_CASE),
        Regex("paid you\\s*$cur$amount", RegexOption.IGNORE_CASE),
        Regex("$cur$amount.{0,60}?(?:credited|received)", RegexOption.IGNORE_CASE),
    )
    // money going OUT, failures, and promotions that also contain "received" or an amount
    private val ignore = Regex("fail|declin|reject|insufficient|cancel|error|debit|sent to|paid to|you paid|request|cashback|reward|offer|win |scratch|reminder|bill due|pending", RegexOption.IGNORE_CASE)

    // the same notification can be posted again when an app updates it: reported once
    private val seen = LinkedHashMap<String, Long>()

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.packageName !in upiPackages) return
        val ex = sbn.notification?.extras ?: return
        val text = listOf("android.title", "android.text", "android.bigText").mapNotNull { ex.getCharSequence(it)?.toString() }.joinToString(" ").trim()
        if (text.isEmpty() || ignore.containsMatchIn(text)) return
        val paid = credit.firstNotNullOfOrNull { it.find(text)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull() } ?: return
        if (paid <= 0) return

        val key = "${sbn.packageName}|${sbn.key}|$text"
        synchronized(seen) {
            val now = System.currentTimeMillis()
            seen.entries.removeAll { now - it.value > 10 * 60_000 }
            if (seen.containsKey(key)) return
            seen[key] = now
        }
        val prefs = getSharedPreferences("optibill", MODE_PRIVATE)
        val token = prefs.getString("token", null) ?: return
        val server = prefs.getString("server", null) ?: return
        val body = JSONObject().put("amount", paid).put("sourceApp", sbn.packageName).put("notificationText", text.take(200)).put("detectedAt", sbn.postTime).toString()
        Thread { report(server, token, body) }.start()
    }

    /** up to 4 tries (a phone may have no signal for a moment); 401 / 403 means the sign-in ended: no point retrying */
    private fun report(server: String, token: String, body: String) {
        for (attempt in 1..4) {
            try {
                val c = URL("$server/api/shop/payment-notification").openConnection() as HttpURLConnection
                c.requestMethod = "POST"; c.connectTimeout = 10_000; c.readTimeout = 10_000; c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("Authorization", "Bearer $token")
                c.outputStream.use { it.write(body.toByteArray()) }
                val code = c.responseCode
                c.disconnect()
                if (code in 200..299 || code == 401 || code == 403 || code == 400) return
            } catch (e: Exception) {
                Log.w("OptiBill", "report failed: ${e.message}")
            }
            Thread.sleep(attempt * 5_000L)
        }
    }
}
