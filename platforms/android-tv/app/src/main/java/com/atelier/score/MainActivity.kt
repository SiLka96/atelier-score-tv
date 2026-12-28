package com.atelier.score

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import kotlin.random.Random

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var billingManager: BillingManager
    private var remoteServer: LocalRemoteServer? = null
    private var pairingPin: String = generatePin()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemUi()

        webView = WebView(this).apply {
            setBackgroundColor(0xFF1C1B19.toInt())
            isFocusable = true
            isFocusableInTouchMode = true
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    return false
                }
            }
            addJavascriptInterface(AtelierNativeBridge(), "AtelierNativeBridge")
        }

        setContentView(webView)
        webView.requestFocus()

        billingManager = BillingManager(
            activity = this,
            onEntitlementChanged = { isPro, activeSku ->
                val payload = JSONObject()
                    .put("isPro", isPro)
                    .put("sku", activeSku ?: "")
                    .toString()
                dispatchToWebView("atelier:billing", payload)
            }
        )
        billingManager.startConnection()

        remoteServer = LocalRemoteServer(
            context = this,
            port = REMOTE_PORT,
            pinProvider = { pairingPin },
            urlProvider = { getRemoteUrl() },
            onAction = { actionJson ->
                dispatchToWebView("atelier:remoteAction", actionJson)
            }
        ).also { it.start() }

        webView.loadUrl("http://127.0.0.1:$REMOTE_PORT/index.html")
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            val mappedKey = when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_UP -> "ArrowUp"
                KeyEvent.KEYCODE_DPAD_DOWN -> "ArrowDown"
                KeyEvent.KEYCODE_DPAD_LEFT -> "ArrowLeft"
                KeyEvent.KEYCODE_DPAD_RIGHT -> "ArrowRight"
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_NUMPAD_ENTER -> "Enter"
                KeyEvent.KEYCODE_BACK,
                KeyEvent.KEYCODE_ESCAPE -> "Escape"
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "MediaPlayPause"
                else -> null
            }

            if (mappedKey != null) {
                val js = """
                    window.dispatchEvent(new KeyboardEvent('keydown', {
                        key: '$mappedKey',
                        code: '$mappedKey',
                        bubbles: true,
                        cancelable: true
                    }));
                """.trimIndent()
                webView.evaluateJavascript(js, null)
                if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        remoteServer?.stop()
        remoteServer = null
        billingManager.endConnection()
        webView.destroy()
        super.onDestroy()
    }

    private fun dispatchToWebView(eventName: String, jsonPayload: String) {
        val safeJson = JSONObject.quote(jsonPayload)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('$eventName', { detail: JSON.parse($safeJson) }));",
                null
            )
        }
    }

    private fun getLocalIpAddress(): String {
        return try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            val candidates = mutableListOf<Pair<String, Boolean>>()
            while (interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback || nif.isVirtual) continue
                val name = (nif.name ?: "").lowercase()
                if (name.contains("tun") || name.contains("tap") || name.contains("docker") ||
                    name.contains("vbox") || name.contains("vmnet") || name.contains("veth") ||
                    name.contains("tailscale") || name.contains("p2p")
                ) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                        val ip = addr.hostAddress
                        if (!ip.isNullOrBlank() && !ip.startsWith("169.254.")) {
                            val isPrivateLan = ip.startsWith("192.168.") || ip.startsWith("10.") ||
                                Regex("^172\\.(1[6-9]|2\\d|3[01])\\.").containsMatchIn(ip)
                            candidates.add(ip to isPrivateLan)
                        }
                    }
                }
            }
            candidates.firstOrNull { it.second }?.first
                ?: candidates.firstOrNull()?.first
                ?: "127.0.0.1"
        } catch (_: Exception) {
            "127.0.0.1"
        }
    }

    private fun getRemoteUrl(): String = "http://${getLocalIpAddress()}:$REMOTE_PORT/remote?pin=$pairingPin"

    private fun hideSystemUi() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            )
    }

    inner class AtelierNativeBridge {
        @JavascriptInterface
        fun getRemoteInfoJson(): String {
            return JSONObject()
                .put("url", getRemoteUrl())
                .put("host", getLocalIpAddress())
                .put("port", REMOTE_PORT)
                .put("pin", pairingPin)
                .put("platform", "android-tv")
                .toString()
        }

        @JavascriptInterface
        fun getRemoteUrl(): String = this@MainActivity.getRemoteUrl()

        @JavascriptInterface
        fun getPairingPin(): String = pairingPin

        @JavascriptInterface
        fun regeneratePin(): String {
            pairingPin = generatePin()
            remoteServer?.broadcastStateUpdate(
                JSONObject().put("event", "pin_rotated").put("url", this@MainActivity.getRemoteUrl()).toString()
            )
            return pairingPin
        }

        @JavascriptInterface
        fun publishState(stateJson: String) {
            remoteServer?.updateState(stateJson)
        }

        @JavascriptInterface
        fun onStateChanged(stateJson: String) = publishState(stateJson)

        @JavascriptInterface
        fun onSound(soundName: String) {}

        @JavascriptInterface
        fun purchaseSku(sku: String) {
            runOnUiThread { billingManager.launchPurchase(sku) }
        }

        @JavascriptInterface
        fun restorePurchases() {
            billingManager.restorePurchases()
        }

        @JavascriptInterface
        fun getBillingProductsJson(): String = billingManager.getProductsJson()

        @JavascriptInterface
        fun isProUnlocked(): Boolean = billingManager.isProUnlocked()

        @JavascriptInterface
        fun exitApp() {
            runOnUiThread { finish() }
        }
    }

    companion object {
        const val REMOTE_PORT = 8787
        private fun generatePin(): String = Random.nextInt(1000, 10000).toString()
    }
}
