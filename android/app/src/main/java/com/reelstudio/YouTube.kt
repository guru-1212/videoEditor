package com.reelstudio

import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * YouTube with the user's own Google project. Sign-in is Google's "TVs and limited input devices"
 * flow: the app shows a code that the user types at google.com/device, so no password and no
 * redirect pass through the app.
 */
class YouTube(private val secrets: Secrets) {
    class Code(val userCode: String, val url: String, val device: String, val interval: Long, val expiresAt: Long)

    val connected get() = secrets.get(REFRESH).isNotEmpty()

    fun requestCode(clientId: String): Code {
        val r = Http.postForm("$OAUTH/device/code", mapOf("client_id" to clientId, "scope" to SCOPE)).expect("Google sign-in")
        val o = r.json()
        return Code(
            o.getString("user_code"),
            o.getString("verification_url"),
            o.getString("device_code"),
            o.optLong("interval", 5),
            System.currentTimeMillis() + o.optLong("expires_in", 1800) * 1000,
        )
    }

    /** True once the user has allowed access; false while still waiting for them. */
    fun finishSignIn(clientId: String, clientSecret: String, code: Code): Boolean {
        val r = Http.postForm(
            "$OAUTH/token",
            mapOf(
                "client_id" to clientId,
                "client_secret" to clientSecret,
                "device_code" to code.device,
                "grant_type" to "urn:ietf:params:oauth:grant-type:device_code",
            ),
        )
        if (!r.ok) {
            val error = r.json().optString("error")
            if (error == "authorization_pending" || error == "slow_down") return false
            throw PublishError("Google sign-in: ${r.error()}")
        }
        secrets.put(CLIENT_ID, clientId)
        secrets.put(CLIENT_SECRET, clientSecret)
        secrets.put(REFRESH, r.json().getString("refresh_token"))
        return true
    }

    fun signOut() = secrets.remove(CLIENT_ID, CLIENT_SECRET, REFRESH)

    private fun accessToken(): String {
        val r = Http.postForm(
            "$OAUTH/token",
            mapOf(
                "client_id" to secrets.get(CLIENT_ID),
                "client_secret" to secrets.get(CLIENT_SECRET),
                "refresh_token" to secrets.get(REFRESH),
                "grant_type" to "refresh_token",
            ),
        )
        if (r.json().optString("error") == "invalid_grant") {
            throw PublishError("YouTube sign-in has expired. Connect YouTube again in Accounts.")
        }
        return r.expect("Google sign-in").json().getString("access_token")
    }

    /**
     * Upload the video; with [publishAt] YouTube keeps it private until then. An interrupted upload
     * is continued at [target]'s session, so the same post never makes two videos.
     */
    fun upload(post: Post, target: PostTarget, video: File, publishAt: Long?, keep: () -> Unit): String {
        val auth = mapOf("Authorization" to "Bearer ${accessToken()}")
        var from = 0L
        if (target.session.isNotEmpty()) {
            val status = Http.send("PUT", target.session, auth + ("Content-Range" to "bytes */${video.length()}"), ByteArray(0))
            when {
                status.ok -> return status.json().getString("id")
                status.code == 308 -> from = status.header("Range").substringAfter('-', "").toLongOrNull()?.plus(1) ?: 0L
                status.code >= 500 -> status.expect("YouTube upload")
                else -> target.session = ""
            }
        }
        if (target.session.isEmpty()) {
            val title = post.title.ifBlank { post.caption.lineSequence().firstOrNull().orEmpty() }
                .replace("<", "").replace(">", "").trim().take(100).ifBlank { "Reel" }
            val status = JSONObject().put("selfDeclaredMadeForKids", post.madeForKids)
            if (publishAt != null) status.put("privacyStatus", "private").put("publishAt", iso(publishAt))
            else status.put("privacyStatus", "public")
            val body = JSONObject()
                .put("snippet", JSONObject().put("title", title).put("description", post.caption.replace("<", "").replace(">", "").take(5000)).put("categoryId", "22"))
                .put("status", status)
            val r = Http.send(
                "POST",
                "$API/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
                auth + mapOf(
                    "Content-Type" to "application/json; charset=UTF-8",
                    "X-Upload-Content-Length" to video.length().toString(),
                    "X-Upload-Content-Type" to "video/mp4",
                ),
                body.toString().toByteArray(),
            ).expect("YouTube")
            target.session = r.header("Location")
            if (target.session.isEmpty()) throw PublishError("YouTube did not start the upload", retry = true)
            from = 0
            keep()
        }
        val headers = mutableMapOf("Content-Type" to "video/mp4")
        headers.putAll(auth)
        if (from > 0) headers["Content-Range"] = "bytes $from-${video.length() - 1}/${video.length()}"
        val r = Http.send("PUT", target.session, headers, file = video, from = from)
        if (r.code == 308) throw PublishError("YouTube upload was interrupted", retry = true)
        return r.expect("YouTube upload").json().getString("id")
    }

    fun delete(videoId: String) {
        Http.delete("$API/youtube/v3/videos?id=$videoId", mapOf("Authorization" to "Bearer ${accessToken()}")).expect("YouTube")
    }

    private fun iso(at: Long) = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }
        .format(Date(at))

    private companion object {
        const val OAUTH = "https://oauth2.googleapis.com"
        const val API = "https://www.googleapis.com"
        const val SCOPE = "https://www.googleapis.com/auth/youtube"
        const val CLIENT_ID = "youtube.client_id"
        const val CLIENT_SECRET = "youtube.client_secret"
        const val REFRESH = "youtube.refresh_token"
    }
}
