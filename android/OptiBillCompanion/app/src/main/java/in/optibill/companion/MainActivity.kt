package `in`.optibill.companion

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** The one screen: sign in once, allow notification access once. After that the app does its work in the background. */
class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var connected: TextView
    private lateinit var form: LinearLayout
    private val prefs get() = getSharedPreferences("optibill", MODE_PRIVATE)

    private fun field(hint: String, type: Int = InputType.TYPE_CLASS_TEXT) = EditText(this).apply { this.hint = hint; inputType = type; setSingleLine() }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 64, 48, 48) }
        root.addView(TextView(this).apply { text = "OptiBill Companion"; textSize = 24f })
        connected = TextView(this).apply { textSize = 16f; setPadding(0, 24, 0, 8) }
        status = TextView(this).apply { textSize = 16f; setPadding(0, 8, 0, 24) }
        form = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val server = field("OptiBill address", InputType.TYPE_TEXT_VARIATION_URI).apply { setText(prefs.getString("server", "https://optibill.vercel.app")) }
        val user = field("Username (the one you sign in to OptiBill with)")
        val pass = field("Password", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val msg = TextView(this).apply { setTextColor(0xFFB00020.toInt()) }
        val login = Button(this).apply { text = "Sign in" }
        login.setOnClickListener {
            val base = server.text.toString().trim().trimEnd('/')
            if (!base.startsWith("https://")) { msg.text = "The address must start with https://"; return@setOnClickListener }
            login.isEnabled = false; msg.text = "Signing in…"
            Thread {
                var result = ""
                try {
                    val c = URL("$base/api/companion/login").openConnection() as HttpURLConnection
                    c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 15_000; c.readTimeout = 15_000
                    c.setRequestProperty("Content-Type", "application/json")
                    c.outputStream.use { it.write(JSONObject().put("username", user.text.toString().trim()).put("password", pass.text.toString()).toString().toByteArray()) }
                    val text = (if (c.responseCode in 200..299) c.inputStream else c.errorStream).bufferedReader().readText()
                    val j = JSONObject(text)
                    if (c.responseCode in 200..299) {
                        prefs.edit().putString("server", base).putString("token", j.getString("token")).putString("shop", j.getString("shopName")).apply()
                    } else result = j.optString("error", "Could not sign in")
                } catch (e: Exception) { result = "Could not reach OptiBill: ${e.message}" }
                runOnUiThread { login.isEnabled = true; msg.text = result; pass.setText(""); refresh() }
            }.start()
        }
        listOf(server, user, pass, login, msg).forEach { form.addView(it) }
        val grant = Button(this).apply { text = "Grant Notification Permission" }
        grant.setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        val logout = Button(this).apply { text = "Sign out" }
        logout.setOnClickListener { prefs.edit().remove("token").remove("shop").apply(); refresh() }
        listOf(connected, form, grant, status, logout).forEach { root.addView(it) }
        setContentView(root)
    }

    override fun onResume() { super.onResume(); refresh() }

    private fun listening() = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")?.contains(packageName) == true

    private fun refresh() {
        val shop = prefs.getString("shop", null)
        val signedIn = prefs.getString("token", null) != null
        connected.text = if (signedIn) "✅ Connected to $shop" else "Not signed in"
        form.visibility = if (signedIn) android.view.View.GONE else android.view.View.VISIBLE
        status.text = if (listening() && signedIn) "🟢 Listening for payments" else "🔴 Permission needed"
    }
}
