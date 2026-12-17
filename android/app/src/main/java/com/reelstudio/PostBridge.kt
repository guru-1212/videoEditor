package com.reelstudio

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * `window.ReelStudioPosts` in the page (see src/lib/client/posting.ts): the Post screen. Calls
 * answer at once; anything that needs the internet runs in the background and the page asks for
 * the result with [state].
 */
class PostBridge(private val activity: MainActivity) {
    private val context = activity.applicationContext
    private val store = PostStore(context)
    private val pool = Executors.newCachedThreadPool()
    private val uploads = ConcurrentHashMap<String, FileOutputStream>()

    @Volatile private var busy = ""
    @Volatile private var error = ""
    @Volatile private var code: YouTube.Code? = null
    @Volatile private var pages: List<Meta.Page> = emptyList()

    init {
        pool.execute { Posting.rearm(context) }
    }

    /* The video of a new post, sent by the page in base64 pieces. */

    @JavascriptInterface
    fun videoStart(): String {
        val id = UUID.randomUUID().toString().replace("-", "").take(16)
        // Videos left over from posts that were never saved.
        val used = store.all().map { it.video }.toSet()
        store.media.listFiles()?.filter { it.name !in used && System.currentTimeMillis() - it.lastModified() > 60 * PostRules.MINUTE }?.forEach { it.delete() }
        uploads[id] = FileOutputStream(File(store.media, "$id.mp4"))
        return id
    }

    @JavascriptInterface
    fun videoChunk(id: String, base64: String) {
        val out = uploads[id] ?: throw IllegalStateException("No video being added")
        out.write(Base64.decode(base64, Base64.DEFAULT))
    }

    @JavascriptInterface
    fun videoFinish(id: String) {
        uploads.remove(id)?.close()
    }

    /* Posts. */

    /**
     * JSON: { title, caption, at, platforms: [...], madeForKids, video | replaces }. [video] is a
     * finished videoStart id; [replaces] edits a post, keeping its video. Returns "" or a problem.
     */
    @JavascriptInterface
    fun create(json: String): String {
        val o = JSONObject(json)
        val old = o.optString("replaces").takeIf { it.isNotEmpty() }?.let { store.get(it) }
        val video = old?.video ?: "${o.optString("video")}.mp4"
        if (!File(store.media, video).exists()) return "Choose a video first."
        val wanted = o.getJSONArray("platforms")
        val platforms = List(wanted.length()) { wanted.getString(it) }.filter { it in PostRules.PLATFORMS }.distinct()
        if (platforms.isEmpty()) return "Tick at least one app."
        // An app that already has this post is not sent it again by an edit.
        val done = old?.targets?.filter { it.state in listOf(PostRules.POSTED, PostRules.OPENED) }?.map { it.platform }.orEmpty()
        val targets = platforms.filter { it !in done }.map {
            PostTarget(it, if (PostRules.needsUser(it, Posting.connected(context, it))) PostRules.REMIND else PostRules.WAITING)
        }
        if (targets.isEmpty()) return "Already posted there."
        val now = System.currentTimeMillis()
        val post = Post(
            UUID.randomUUID().toString().replace("-", "").take(16),
            o.optString("title").trim(),
            o.optString("caption").trim(),
            o.optLong("at", now).coerceAtLeast(now),
            now,
            video,
            o.optBoolean("madeForKids"),
            targets.toMutableList(),
        )
        store.add(post)
        if (old != null) remove(old.id)
        Posting.arrange(context, post)
        return ""
    }

    /** Cancel a post; anything a platform is still holding for later is deleted there too. */
    @JavascriptInterface
    fun remove(id: String) {
        val post = store.get(id) ?: return
        Posting.cancel(context, post)
        store.remove(id)
        val held = post.targets.filter { it.state == PostRules.SCHEDULED && it.remoteId.isNotEmpty() && post.at > System.currentTimeMillis() }
        if (held.isEmpty()) return
        pool.execute {
            for (t in held) {
                try {
                    if (t.platform == PostRules.YOUTUBE) Posting.youtube(context).delete(t.remoteId)
                    else Posting.meta(context).deleteFacebook(t.remoteId)
                } catch (e: Exception) {
                    error = "${Posting.name(t.platform)} still has the scheduled video. Delete it in the ${Posting.name(t.platform)} app. (${e.message})"
                    Posting.notify(context, "$id${t.platform}", "Delete it in ${Posting.name(t.platform)}", error)
                }
            }
        }
    }

    /** Try a failed or missed app again, now. */
    @JavascriptInterface
    fun retry(id: String, platform: String) {
        val manual = PostRules.needsUser(platform, Posting.connected(context, platform))
        store.update(id) { post ->
            post.target(platform)?.let {
                val later = post.at > System.currentTimeMillis()
                it.state = if (!manual) PostRules.WAITING else if (later) PostRules.REMIND else PostRules.READY
                it.message = if (!manual) "Trying again…" else if (later) "" else "Tap Share, then press send there."
                it.tries = 0
            }
        }
        if (!manual) Posting.enqueue(context, id, platform, replace = true)
    }

    /** Hand the video to the app itself, where the user presses send. Returns "" or a problem. */
    @JavascriptInterface
    fun share(id: String, platform: String): String {
        val post = store.get(id) ?: return "That post is gone."
        val video = store.videoOf(post)
        if (!video.exists()) return "The video file is missing."
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.posts", video)
        if (post.caption.isNotEmpty()) {
            activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("caption", post.caption))
        }
        val opened = intents(uri, post, platform).any { open(it) }
        if (!opened) return "${Posting.name(platform)} isn't installed on this phone."
        store.updateTarget(id, platform) {
            if (it.state != PostRules.POSTED && it.state != PostRules.SCHEDULED) {
                it.state = PostRules.OPENED
                it.message = "Opened. Press send there." + if (post.caption.isNotEmpty()) " The caption is copied: paste it." else ""
            }
        }
        return ""
    }

    private fun intents(uri: Uri, post: Post, platform: String): List<Intent> {
        fun send(pkg: String) = Intent(Intent.ACTION_SEND)
            .setType("video/mp4")
            .setPackage(pkg)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TEXT, post.caption)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

        return when (platform) {
            PostRules.WHATSAPP -> listOf("com.whatsapp", "com.whatsapp.w4b").flatMap { pkg ->
                context.grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                // WhatsApp's "Share to Status", else its normal share list (which has My status).
                val status = Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/status"))
                    .setPackage(pkg)
                    .putExtra("source_app_package_name", context.packageName)
                    .putExtra("share_type", "SHARE_TO_STATUS")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                listOf(status, send(pkg))
            }
            PostRules.INSTAGRAM -> listOf(send("com.instagram.android"))
            PostRules.FACEBOOK -> listOf(send("com.facebook.katana"), send("com.facebook.lite"))
            else -> listOf(send("com.google.android.youtube"))
        }
    }

    private fun open(intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (ignored: ActivityNotFoundException) {
        false
    }

    /* Accounts. */

    /** Google shows the code at google.com/device; this waits for the user to type it there. */
    @JavascriptInterface
    fun youtubeConnect(clientId: String, clientSecret: String) = background("youtube") {
        val youtube = Posting.youtube(context)
        val asked = youtube.requestCode(clientId.trim())
        code = asked
        while (code === asked && System.currentTimeMillis() < asked.expiresAt) {
            Thread.sleep((asked.interval + 1) * 1000)
            if (youtube.finishSignIn(clientId.trim(), clientSecret.trim(), asked)) {
                code = null
                return@background
            }
        }
        if (code === asked) {
            code = null
            throw PublishError("The code ran out. Tap Connect again.")
        }
    }

    @JavascriptInterface
    fun metaConnect(appId: String, appSecret: String, token: String) = background("meta") {
        val meta = Posting.meta(context)
        val found = meta.pages(appId.trim(), appSecret.trim(), token.trim())
        if (found.isEmpty()) throw PublishError("No Facebook Page found. Create a Page and give the token access to it.")
        if (found.size == 1) meta.use(found[0])
        pages = if (found.size == 1) emptyList() else found
    }

    @JavascriptInterface
    fun metaChoose(pageId: String) {
        pages.find { it.id == pageId }?.let { Posting.meta(context).use(it) }
        pages = emptyList()
    }

    @JavascriptInterface
    fun disconnect(which: String) {
        if (which == "youtube") {
            code = null
            busy = ""
            Posting.youtube(context).signOut()
        } else {
            pages = emptyList()
            Posting.meta(context).signOut()
        }
        error = ""
    }

    private fun background(what: String, task: () -> Unit) {
        busy = what
        error = ""
        pool.execute {
            try {
                task()
            } catch (e: Exception) {
                error = e.message ?: "Could not connect"
            } finally {
                if (busy == what) busy = ""
            }
        }
    }

    /* Permissions. */

    @JavascriptInterface
    fun askNotifications() = activity.runOnUiThread {
        if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
        }
    }

    @JavascriptInterface
    fun openAlarmSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            open(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}")))
        }
    }

    /** Everything the Post screen shows. */
    @JavascriptInterface
    fun state(): String {
        val youtube = Posting.youtube(context)
        val meta = Posting.meta(context)
        val asked = code
        val accounts = JSONObject()
            .put("youtube", youtube.connected)
            .put("facebook", if (meta.facebookConnected) meta.pageName else "")
            .put("instagram", if (meta.instagramConnected) meta.instagramName else "")
        val notifications = Build.VERSION.SDK_INT < 33 ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return JSONObject()
            .put("accounts", accounts)
            .put("posts", JSONArray().also { a ->
                store.all().sortedByDescending { it.at }.forEach { post ->
                    val json = post.json()
                    val list = json.getJSONArray("targets")
                    for (i in 0 until list.length()) list.getJSONObject(i).remove("session")
                    a.put(json)
                }
            })
            .put("busy", busy)
            .put("error", error)
            .put("code", if (asked == null) JSONObject.NULL else JSONObject().put("code", asked.userCode).put("url", asked.url))
            .put("pages", JSONArray().also { a -> pages.forEach { a.put(JSONObject().put("id", it.id).put("name", it.name).put("instagram", it.igName)) } })
            .put("notifications", notifications)
            .put("exactAlarms", Posting.exactAlarmsAllowed(context))
            .toString()
    }
}
