package com.crownandclash.tv

import android.content.res.AssetManager
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.engine.ApplicationEngine
import io.ktor.server.engine.embeddedServer
import io.ktor.server.response.respondBytes
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

class LocalGameServer(
    private val assets: AssetManager,
    private val port: Int = 8080
) {
    private var engine: ApplicationEngine? = null
    private val tvSession = AtomicReference<DefaultWebSocketServerSession?>(null)
    private val phoneSessions = ConcurrentHashMap<String, DefaultWebSocketServerSession>()
    private val lastStateJson = AtomicReference<String?>(null)

    fun start() {
        if (engine != null) return
        engine = embeddedServer(CIO, port = port, host = "0.0.0.0") {
            install(WebSockets)
            routing {
                get("/api/info") {
                    val ip = NetworkUtils.getLocalIpv4Address()
                    val url = "http://$ip:$port/phone.html"
                    call.respondText("""{"joinUrl":"$url"}""", ContentType.Application.Json)
                }

                webSocket("/ws") {
                    val role = call.request.queryParameters["role"] ?: "phone"
                    val clientId = call.request.queryParameters["clientId"] ?: "unknown"

                    if (role == "tv") {
                        tvSession.set(this)
                        try {
                            for (frame in incoming) {
                                if (frame is Frame.Text) {
                                    val text = frame.readText()
                                    lastStateJson.set(text)
                                    for (phone in phoneSessions.values) {
                                        runCatching { phone.send(Frame.Text(text)) }
                                    }
                                }
                            }
                        } finally {
                            tvSession.compareAndSet(this, null)
                        }
                    } else {
                        phoneSessions[clientId] = this
                        lastStateJson.get()?.let { cached ->
                            runCatching { send(Frame.Text(cached)) }
                        }
                        try {
                            for (frame in incoming) {
                                if (frame is Frame.Text) {
                                    val text = frame.readText()
                                    tvSession.get()?.let { tv ->
                                        runCatching { tv.send(Frame.Text(text)) }
                                    }
                                }
                            }
                        } finally {
                            phoneSessions.remove(clientId, this)
                            tvSession.get()?.let { tv ->
                                val disc = """{"type":"clientDisconnected","clientId":"$clientId"}"""
                                runCatching { tv.send(Frame.Text(disc)) }
                            }
                        }
                    }
                }

                get("/{path...}") {
                    val rel = call.parameters.getAll("path")?.joinToString("/").orEmpty()
                    val clean = if (rel.isBlank()) "tv.html" else rel
                    if (clean.contains("..")) {
                        call.respondText("Forbidden", status = HttpStatusCode.Forbidden)
                        return@get
                    }
                    val assetPath = "web/$clean"
                    val bytes = runCatching { assets.open(assetPath).use { it.readBytes() } }.getOrNull()
                    if (bytes == null) {
                        call.respondText("Not Found", status = HttpStatusCode.NotFound)
                    } else {
                        call.respondBytes(bytes, contentTypeFor(clean))
                    }
                }
            }
        }.start(wait = false)
    }

    fun stop() {
        engine?.stop(500, 1500)
        engine = null
    }

    private fun contentTypeFor(path: String): ContentType = when {
        path.endsWith(".html") -> ContentType.Text.Html
        path.endsWith(".js") -> ContentType.Application.JavaScript
        path.endsWith(".css") -> ContentType.Text.CSS
        path.endsWith(".svg") -> ContentType.Image.SVG
        path.endsWith(".png") -> ContentType.Image.PNG
        path.endsWith(".json") -> ContentType.Application.Json
        else -> ContentType.Application.OctetStream
    }
}
