package com.reelstudio

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Photos and videos shared to the app from the gallery (Share → Reel Studio). The system lets us
 * read them only for a short time, so they are copied right away into cache/shared/<batch>/ and
 * served to the page at /shared/<batch>/<file> (see MainActivity). The page imports them into a
 * project like picked files, then asks to delete the copies (cleanup).
 */
class SharedMedia(private val context: Context) {
    private class Item(val name: String, val mime: String) {
        @Volatile var file: String? = null
    }

    private class Batch(val id: String, val items: List<Item>) {
        @Volatile var status = "copying"
        @Volatile var copied = 0
        @Volatile var skipped = 0
        @Volatile var message = ""
    }

    private val batches = ConcurrentHashMap<String, Batch>()
    private val pool = Executors.newSingleThreadExecutor()

    val dir: File
        get() = File(context.cacheDir, DIR).apply { mkdirs() }

    init {
        // Copies left from an earlier run that the page never imported.
        pool.execute { dir.listFiles()?.forEach { it.deleteRecursively() } }
    }

    /** The batch id for a share of photos/videos, or null when the intent isn't one. */
    fun receive(intent: Intent?): String? {
        val all = streams(intent)
        if (all.isEmpty()) return null
        val uris = all.take(MAX)
        val items = uris.map { uri ->
            val mime = (runCatching { context.contentResolver.getType(uri) }.getOrNull() ?: intent?.type ?: "").lowercase()
            Item(withExtension(nameOf(uri), mime), mime) to uri
        }
        val id = UUID.randomUUID().toString().replace("-", "").take(12)
        val batch = Batch(id, items.map { it.first })
        batch.skipped = all.size - uris.size
        batches[id] = batch
        pool.execute { copy(batch, items) }
        return id
    }

    fun status(id: String): String {
        val b = batches[id] ?: return JSONObject().put("status", "error").put("message", "These shared files are gone. Share them again.").toString()
        val files = JSONArray()
        for (it in b.items) {
            val f = it.file ?: continue
            files.put(JSONObject().put("path", "/$DIR/$id/$f").put("name", it.name).put("mime", it.mime))
        }
        return JSONObject()
            .put("status", b.status)
            .put("total", b.items.size)
            .put("copied", b.copied)
            .put("skipped", b.skipped)
            .put("message", b.message)
            .put("files", files)
            .toString()
    }

    fun cleanup(id: String) {
        batches.remove(id)
        pool.execute { File(dir, id).deleteRecursively() }
    }

    private fun copy(batch: Batch, items: List<Pair<Item, Uri>>) {
        val out = File(dir, batch.id).apply { mkdirs() }
        items.forEachIndexed { i, (item, uri) ->
            if (!item.mime.startsWith("image/") && !item.mime.startsWith("video/")) {
                batch.skipped++
                return@forEachIndexed
            }
            try {
                val safe = item.name.replace(Regex("[^A-Za-z0-9._ -]"), "_").ifBlank { "shared" }
                val name = "$i-$safe"
                context.contentResolver.openInputStream(uri)?.use { input ->
                    File(out, name).outputStream().use { input.copyTo(it, 1 shl 16) }
                } ?: throw IllegalStateException("unreadable")
                item.file = name
                batch.copied++
            } catch (e: Exception) {
                batch.skipped++
            }
        }
        if (batch.copied == 0) {
            batch.status = "error"
            batch.message = if (batch.skipped > 0) "Only photos and videos can be added to a reel." else "Couldn't read the shared files."
        } else {
            batch.status = "done"
        }
    }

    private fun streams(intent: Intent?): List<Uri> {
        if (intent == null) return emptyList()
        return when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(stream(intent))
            Intent.ACTION_SEND_MULTIPLE -> streamList(intent)
            else -> emptyList()
        }
    }

    @Suppress("DEPRECATION")
    private fun stream(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)

    @Suppress("DEPRECATION")
    private fun streamList(intent: Intent): List<Uri> =
        (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)).orEmpty().filterNotNull()

    private fun nameOf(uri: Uri): String {
        val fromProvider = runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()
        return fromProvider ?: uri.lastPathSegment?.substringAfterLast('/') ?: "shared"
    }

    /** Gallery links often have no file name ("…/media/1234"): add the extension the type implies. */
    private fun withExtension(name: String, mime: String): String {
        if (name.substringAfterLast('/').contains('.')) return name
        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: return name
        return "$name.$ext"
    }

    companion object {
        const val DIR = "shared"
        /** Most photos and videos one share brings in. */
        const val MAX = 60
    }
}
