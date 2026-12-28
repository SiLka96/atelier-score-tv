package com.atelier.score

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Embedded pure-Kotlin HTTP + RFC 6455 WebSocket server for Atelier Score LAN Remote.
 * Listens on port 8787 and serves assets/www/remote.html plus JSON control endpoints:
 *   GET  /             -> redirects or serves remote.html
 *   GET  /remote       -> serves assets/www/remote.html
 *   GET  /api/info     -> returns server info & PIN requirement
 *   GET  /api/state    -> returns latest scoreboard state (PIN enforced)
 *   POST /api/action   -> forwards remote action JSON to MainActivity WebView (PIN enforced)
 *   WS   /ws           -> RFC 6455 real-time bidirectional state/action socket (PIN enforced)
 */
class LocalRemoteServer(
    private val context: Context,
    private val port: Int = 8787,
    private val pinProvider: () -> String,
    private val urlProvider: () -> String,
    private val onAction: (String) -> Unit
) {
    private val running = AtomicBoolean(false)
    private val acceptExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val executor: ExecutorService = ThreadPoolExecutor(
        2,
        16,
        30L,
        TimeUnit.SECONDS,
        LinkedBlockingQueue(32),
        ThreadPoolExecutor.AbortPolicy()
    )
    private val stateRef = AtomicReference("{}")
    private val wsClients = CopyOnWriteArraySet<OutputStream>()
    private var serverSocket: ServerSocket? = null

    fun start() {
        if (!running.compareAndSet(false, true)) return
        acceptExecutor.execute {
            try {
                val socket = ServerSocket(port).apply { reuseAddress = true }
                serverSocket = socket
                while (running.get()) {
                    val client = socket.accept()
                    try {
                        executor.execute { handleClient(client) }
                    } catch (_: Exception) {
                        try {
                            client.close()
                        } catch (_: Exception) {
                        }
                    }
                }
            } catch (_: Exception) {
                // Socket closed during shutdown
            }
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        wsClients.clear()
        acceptExecutor.shutdownNow()
        executor.shutdownNow()
    }

    fun updateState(stateJson: String) {
        stateRef.set(stateJson)
        broadcastStateUpdate(stateJson)
    }

    fun broadcastStateUpdate(payload: String) {
        val frame = encodeTextFrame(payload)
        for (out in wsClients) {
            try {
                synchronized(out) {
                    out.write(frame)
                    out.flush()
                }
            } catch (_: Exception) {
                wsClients.remove(out)
            }
        }
    }

    private fun isPinValid(provided: String?): Boolean {
        if (provided.isNullOrEmpty()) return false
        val expected = pinProvider().toByteArray(StandardCharsets.UTF_8)
        val actual = provided.toByteArray(StandardCharsets.UTF_8)
        return MessageDigest.isEqual(expected, actual)
    }

    private fun handleClient(socket: Socket) {
        socket.use { client ->
            client.soTimeout = 30_000
            val input = BufferedInputStream(client.getInputStream())
            val output = BufferedOutputStream(client.getOutputStream())
            val headerBytes = readUntilDoubleCrlf(input) ?: return
            val headerText = String(headerBytes, StandardCharsets.US_ASCII)
            val lines = headerText.split("\r\n").filter { it.isNotEmpty() }
            if (lines.isEmpty()) return

            val requestParts = lines[0].split(" ")
            if (requestParts.size < 2) return
            val method = requestParts[0].uppercase()
            val rawTarget = requestParts[1]
            val path = rawTarget.substringBefore("?")
            val query = parseQueryParams(rawTarget.substringAfter("?", ""))

            val headers = mutableMapOf<String, String>()
            for (i in 1 until lines.size) {
                val idx = lines[i].indexOf(':')
                if (idx > 0) {
                    headers[lines[i].substring(0, idx).trim().lowercase()] =
                        lines[i].substring(idx + 1).trim()
                }
            }

            // RFC 6455 WebSocket upgrade
            val wsKey = headers["sec-websocket-key"]
            if (method == "GET" && path == "/ws" && !wsKey.isNullOrBlank()) {
                val providedPin = query["pin"] ?: headers["x-atelier-pin"]
                if (!isPinValid(providedPin)) {
                    sendJson(output, 403, "Forbidden", """{"error":"Invalid PIN"}""")
                    return
                }
                handleWebSocket(wsKey, input, output)
                return
            }

            // CORS preflight
            if (method == "OPTIONS") {
                sendResponse(output, 204, "No Content", "text/plain", ByteArray(0))
                return
            }

            when {
                method == "GET" && (path == "/" || path == "/remote" || path == "/remote.html") -> {
                    val htmlBytes = loadAssetBytes("www/remote.html")
                    if (htmlBytes != null) {
                        sendResponse(output, 200, "OK", "text/html; charset=utf-8", htmlBytes)
                    } else {
                        sendJson(output, 404, "Not Found", """{"error":"remote.html not bundled"}""")
                    }
                }

                method == "GET" && path == "/api/info" -> {
                    val info = JSONObject()
                        .put("app", "Atelier Score")
                        .put("port", port)
                        .put("pinRequired", true)
                        .put("wsPath", "/ws")
                        .put("urlHint", urlProvider().substringBefore("?"))
                        .toString()
                    sendJson(output, 200, "OK", info)
                }

                method == "GET" && path == "/api/state" -> {
                    val pin = headers["x-atelier-pin"] ?: query["pin"]
                    if (!isPinValid(pin)) {
                        sendJson(output, 401, "Unauthorized", """{"error":"PIN required"}""")
                        return
                    }
                    sendJson(output, 200, "OK", stateRef.get())
                }

                method == "POST" && path == "/api/action" -> {
                    val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
                    val bodyBytes = readExact(input, contentLength)
                    val bodyText = String(bodyBytes, StandardCharsets.UTF_8)
                    val json = try {
                        JSONObject(bodyText)
                    } catch (_: Exception) {
                        sendJson(output, 400, "Bad Request", """{"error":"Invalid JSON"}""")
                        return
                    }

                    val pin = headers["x-atelier-pin"] ?: query["pin"] ?: json.optString("pin", "")
                    if (!isPinValid(pin)) {
                        sendJson(output, 401, "Unauthorized", """{"error":"Invalid PIN"}""")
                        return
                    }

                    onAction(json.toString())
                    sendJson(output, 200, "OK", """{"ok":true}""")
                }

                method == "GET" && path.startsWith("/") -> {
                    val decodedPath = try {
                        URLDecoder.decode(path, "UTF-8")
                    } catch (_: Exception) {
                        sendJson(output, 400, "Bad Request", """{"error":"Bad path"}""")
                        return
                    }
                    val normalizedPath = decodedPath.replace('\\', '/')
                    if (normalizedPath.contains("..") || normalizedPath.contains('\u0000')) {
                        sendJson(output, 403, "Forbidden", """{"error":"Forbidden"}""")
                        return
                    }
                    val cleanRel = normalizedPath.trimStart('/')
                    if (cleanRel.isEmpty()) {
                        sendJson(output, 404, "Not Found", """{"error":"Not found"}""")
                        return
                    }
                    val assetPath = "www/$cleanRel"
                    val bytes = loadAssetBytes(assetPath)
                    if (bytes != null) {
                        sendResponse(output, 200, "OK", guessContentType(assetPath), bytes)
                    } else {
                        sendJson(output, 404, "Not Found", """{"error":"Not found"}""")
                    }
                }

                else -> sendJson(output, 405, "Method Not Allowed", """{"error":"Method not allowed"}""")
            }
        }
    }

    private fun handleWebSocket(wsKey: String, input: InputStream, output: OutputStream) {
        val acceptRaw = MessageDigest.getInstance("SHA-1")
            .digest((wsKey + WS_GUID).toByteArray(StandardCharsets.US_ASCII))
        val accept = Base64.encodeToString(acceptRaw, Base64.NO_WRAP)

        val handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: $accept\r\n\r\n"
            ).toByteArray(StandardCharsets.US_ASCII)

        synchronized(output) {
            output.write(handshake)
            output.flush()
        }

        wsClients.add(output)
        try {
            // Send current state snapshot immediately upon connect
            val snapshot = encodeTextFrame(stateRef.get())
            synchronized(output) {
                output.write(snapshot)
                output.flush()
            }

            while (running.get()) {
                val b0 = input.read()
                if (b0 == -1) break
                val opcode = b0 and 0x0F
                if (opcode == 0x8) break // Close frame

                val b1 = input.read()
                if (b1 == -1) break
                val masked = (b1 and 0x80) != 0
                var len = (b1 and 0x7F).toLong()
                if (len == 126L) {
                    val h = input.read()
                    val l = input.read()
                    if (h == -1 || l == -1) break
                    len = ((h shl 8) or l).toLong()
                } else if (len == 127L) {
                    len = 0L
                    for (i in 0 until 8) {
                        val v = input.read()
                        if (v == -1) return
                        len = (len shl 8) or v.toLong()
                    }
                }

                if (len < 0 || len > MAX_WS_FRAME_BYTES) break

                val maskKey = if (masked) readExact(input, 4) else ByteArray(0)
                val payload = readExact(input, len.toInt())
                if (masked) {
                    for (i in payload.indices) {
                        payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                    }
                }

                when (opcode) {
                    0x1 -> { // Text frame
                        val text = String(payload, StandardCharsets.UTF_8)
                        onAction(text)
                    }
                    0x9 -> { // Ping -> Pong
                        val pong = encodeFrame(0xA, payload)
                        synchronized(output) {
                            output.write(pong)
                            output.flush()
                        }
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            wsClients.remove(output)
        }
    }

    private fun encodeTextFrame(text: String): ByteArray {
        return encodeFrame(0x1, text.toByteArray(StandardCharsets.UTF_8))
    }

    private fun encodeFrame(opcode: Int, payload: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(0x80 or (opcode and 0x0F))
        val len = payload.size
        when {
            len <= 125 -> out.write(len)
            len <= 65535 -> {
                out.write(126)
                out.write((len shr 8) and 0xFF)
                out.write(len and 0xFF)
            }
            else -> {
                out.write(127)
                for (i in 7 downTo 0) {
                    out.write((len.toLong() shr (i * 8)).toInt() and 0xFF)
                }
            }
        }
        out.write(payload)
        return out.toByteArray()
    }

    private fun sendJson(out: OutputStream, code: Int, status: String, body: String) {
        sendResponse(out, code, status, "application/json; charset=utf-8", body.toByteArray(StandardCharsets.UTF_8))
    }

    private fun sendResponse(out: OutputStream, code: Int, status: String, contentType: String, body: ByteArray) {
        val headers = (
            "HTTP/1.1 $code $status\r\n" +
                "Content-Type: $contentType\r\n" +
                "Content-Length: ${body.size}\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Access-Control-Allow-Headers: Content-Type, X-Atelier-Pin\r\n" +
                "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
                "Connection: close\r\n\r\n"
            ).toByteArray(StandardCharsets.US_ASCII)
        out.write(headers)
        if (body.isNotEmpty()) out.write(body)
        out.flush()
    }

    private fun loadAssetBytes(assetPath: String): ByteArray? {
        return try {
            context.assets.open(assetPath).use { it.readBytes() }
        } catch (_: Exception) {
            null
        }
    }

    private fun readUntilDoubleCrlf(input: InputStream): ByteArray? {
        val buf = ByteArrayOutputStream()
        var matched = 0
        val target = byteArrayOf('\r'.code.toByte(), '\n'.code.toByte(), '\r'.code.toByte(), '\n'.code.toByte())
        while (buf.size() < 16384) {
            val b = input.read()
            if (b == -1) return null
            buf.write(b)
            matched = if (b.toByte() == target[matched]) matched + 1 else if (b.toByte() == target[0]) 1 else 0
            if (matched == target.size) return buf.toByteArray()
        }
        return null
    }

    private fun readExact(input: InputStream, count: Int): ByteArray {
        val out = ByteArray(count.coerceAtLeast(0))
        var offset = 0
        while (offset < out.size) {
            val read = input.read(out, offset, out.size - offset)
            if (read <= 0) break
            offset += read
        }
        return out
    }

    private fun parseQueryParams(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        return query.split("&")
            .mapNotNull { pair ->
                val idx = pair.indexOf('=')
                if (idx <= 0) return@mapNotNull null
                val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                k to v
            }.toMap()
    }

    private fun guessContentType(path: String): String = when {
        path.endsWith(".html") -> "text/html; charset=utf-8"
        path.endsWith(".css") -> "text/css; charset=utf-8"
        path.endsWith(".js") -> "application/javascript; charset=utf-8"
        path.endsWith(".json") || path.endsWith(".webmanifest") -> "application/json; charset=utf-8"
        path.endsWith(".png") -> "image/png"
        path.endsWith(".svg") -> "image/svg+xml"
        path.endsWith(".woff2") -> "font/woff2"
        else -> "application/octet-stream"
    }

    companion object {
        private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        private const val MAX_WS_FRAME_BYTES = 262_144L
    }
}
