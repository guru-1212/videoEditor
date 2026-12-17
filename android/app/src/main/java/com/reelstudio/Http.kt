package com.reelstudio

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** A failed step: [retry] when trying again later can work (no internet, a server error). */
class PublishError(message: String, val retry: Boolean = false) : Exception(message)

class Reply(val code: Int, val body: String, private val connection: HttpURLConnection) {
    val ok get() = code in 200..299
    fun header(name: String): String = connection.getHeaderField(name) ?: ""
    fun json(): JSONObject = runCatching { JSONObject(body) }.getOrDefault(JSONObject())

    /** The platform's own words for what went wrong. */
    fun error(): String {
        val o = json()
        val e = o.optJSONObject("error")
        val text = e?.optString("error_user_msg")?.ifBlank { e.optString("message") }
            ?: o.optString("error_description").ifBlank { o.optString("error") }
        return text.ifBlank { o.optJSONObject("debug_info")?.optString("message") ?: "" }.ifBlank { "HTTP $code" }
    }

    fun expect(what: String): Reply {
        if (ok) return this
        throw PublishError("$what: ${error()}", code >= 500 || code == 429)
    }
}

/**
 * Plain HTTPS to the four hosts that publishing needs. Every request is checked, so a sign-in key
 * can't be sent anywhere else, also when an address comes back from a server.
 */
object Http {
    private val HOSTS = setOf("graph.facebook.com", "rupload.facebook.com", "oauth2.googleapis.com", "www.googleapis.com")

    fun form(params: Map<String, String>): String =
        params.entries.joinToString("&") { "${URLEncoder.encode(it.key, "UTF-8")}=${URLEncoder.encode(it.value, "UTF-8")}" }

    fun get(url: String, headers: Map<String, String> = emptyMap()) = send("GET", url, headers)

    fun delete(url: String, headers: Map<String, String> = emptyMap()) = send("DELETE", url, headers)

    fun postForm(url: String, params: Map<String, String>, headers: Map<String, String> = emptyMap()) =
        send("POST", url, headers + ("Content-Type" to "application/x-www-form-urlencoded"), form(params).toByteArray())

    fun send(
        method: String,
        url: String,
        headers: Map<String, String> = emptyMap(),
        body: ByteArray? = null,
        file: File? = null,
        from: Long = 0,
    ): Reply {
        val address = URL(url)
        if (address.protocol != "https" || address.host !in HOSTS) throw PublishError("Refused to send to ${address.host}")
        try {
            val c = address.openConnection() as HttpURLConnection
            c.requestMethod = method
            c.instanceFollowRedirects = false
            c.connectTimeout = 30_000
            c.readTimeout = 120_000
            headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
            if (file != null) {
                c.doOutput = true
                c.setFixedLengthStreamingMode(file.length() - from)
                RandomAccessFile(file, "r").use { input ->
                    input.seek(from)
                    c.outputStream.use { out ->
                        val buffer = ByteArray(256 * 1024)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            out.write(buffer, 0, n)
                        }
                    }
                }
            } else if (body != null) {
                c.doOutput = true
                c.setFixedLengthStreamingMode(body.size)
                c.outputStream.use { it.write(body) }
            }
            val code = c.responseCode
            val stream = if (code >= 400) c.errorStream else runCatching { c.inputStream }.getOrNull()
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return Reply(code, text, c)
        } catch (e: IOException) {
            throw PublishError("No internet connection", retry = true)
        }
    }
}
