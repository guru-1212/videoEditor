package com.reelstudio

import android.Manifest
import android.content.ContentValues
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.annotation.RequiresApi
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * `window.ReelStudioAndroid` in the page (see src/lib/local/mode.ts and save.ts).
 * Saving streams a file in base64 pieces: videos into Movies/Reel Studio (the gallery), sounds
 * into Music/Reel Studio, other files (project backups) into Download/Reel Studio.
 * The link* calls download a reel from a link (LinkDownloads); the shared* calls hand over photos
 * and videos shared from the gallery (SharedMedia).
 */
class Bridge(private val activity: MainActivity) {
    private class Save(val out: OutputStream, val uri: Uri?, val file: File?, val place: String, val name: String, val type: String)

    private val saves = ConcurrentHashMap<String, Save>()

    /** Why the last save failed, for the page to show. */
    @Volatile private var lastError = ""

    @JavascriptInterface
    fun saveError(): String = lastError

    @JavascriptInterface
    fun saveStart(name: String, mime: String): String {
        val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").ifBlank { "reel.mp4" }
        val type = mime.ifBlank { "video/mp4" }
        val video = type.startsWith("video/")
        val audio = type.startsWith("audio/")
        val folder = when {
            video -> Environment.DIRECTORY_MOVIES
            audio -> Environment.DIRECTORY_MUSIC
            else -> Environment.DIRECTORY_DOWNLOADS
        }
        // The name as it is: theme, date and time, or what the user wrote. Android gives up after about
        // 32 files of one name; then the time is added.
        val timed = stamped(safe)
        lastError = ""
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val collection = when {
                video -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                audio -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
            }
            val places = mutableListOf(collection to folder)
            // A phone that won't take the video in the gallery folder may still take it in Downloads.
            if (video) places += MediaStore.Downloads.EXTERNAL_CONTENT_URI to Environment.DIRECTORY_DOWNLOADS
            for ((where, dir) in places) {
                for (n in listOf(safe, timed)) {
                    try {
                        return create(where, dir, n, type)
                    } catch (e: Exception) {
                        lastError = reason(e)
                    }
                }
            }
            return ""
        }
        return try {
            if (activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                activity.runOnUiThread {
                    activity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
                    Toast.makeText(activity, "Allow storage, then tap Save again", Toast.LENGTH_LONG).show()
                }
                lastError = "Allow storage, then tap Save again"
                return ""
            }
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(folder), FOLDER).apply { mkdirs() }
            val file = File(dir, if (video && File(dir, safe).exists()) timed else safe)
            val id = UUID.randomUUID().toString()
            saves[id] = Save(FileOutputStream(file), null, file, placeOf(folder, file.name), file.name, type)
            id
        } catch (e: Exception) {
            lastError = reason(e)
            ""
        }
    }

    /** A new hidden entry in the phone's media library (Android 10+), shown once the save finishes. */
    @RequiresApi(Build.VERSION_CODES.Q)
    private fun create(where: Uri, folder: String, name: String, type: String): String {
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, type)
            put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/$FOLDER")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = activity.contentResolver.insert(where, values) ?: throw IOException("The phone would not create the file")
        val out = try {
            activity.contentResolver.openOutputStream(uri) ?: throw IOException("The phone would not open the file")
        } catch (e: Exception) {
            runCatching { activity.contentResolver.delete(uri, null, null) }
            throw e
        }
        val id = UUID.randomUUID().toString()
        // A second file of the same name becomes "name (1)".
        val given = runCatching {
            activity.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        }.getOrNull() ?: name
        saves[id] = Save(out, uri, null, placeOf(folder, given), given, type)
        return id
    }

    private fun stamped(name: String) =
        name.substringBeforeLast('.') + "-" + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date()) + "." + name.substringAfterLast('.', "mp4")

    /** Make the finished file visible. If the phone won't, put a copy in Download/Reel Studio. */
    @RequiresApi(Build.VERSION_CODES.Q)
    private fun publish(uri: Uri, s: Save): String {
        return try {
            show(uri)
            s.place
        } catch (first: Exception) {
            try {
                val copy = saves.remove(create(MediaStore.Downloads.EXTERNAL_CONTENT_URI, Environment.DIRECTORY_DOWNLOADS, stamped(s.name), s.type))!!
                val to = copy.uri!!
                try {
                    copy.out.use { out -> activity.contentResolver.openInputStream(uri)!!.use { it.copyTo(out) } }
                    show(to)
                } catch (e: Exception) {
                    runCatching { activity.contentResolver.delete(to, null, null) }
                    throw e
                }
                runCatching { activity.contentResolver.delete(uri, null, null) }
                copy.place + " (the gallery folder refused it: " + reason(first) + ")"
            } catch (second: Exception) {
                throw IOException(reason(first) + " / " + reason(second))
            }
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun show(uri: Uri) {
        activity.contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    }

    private fun placeOf(folder: String, name: String) =
        if (folder == Environment.DIRECTORY_MOVIES) "Saved to your gallery: Movies/$FOLDER/$name" else "Saved to $folder/$FOLDER/$name"

    private fun reason(e: Exception) = (e.message ?: e.javaClass.simpleName).take(160)

    @JavascriptInterface
    fun saveChunk(id: String, base64: String) {
        val s = saves[id] ?: throw IllegalStateException("No save in progress")
        try {
            s.out.write(Base64.decode(base64, Base64.DEFAULT))
        } catch (e: Exception) {
            lastError = reason(e)
            throw e
        }
    }

    /** Where the file went, or "" with [saveError] saying why it didn't. */
    @JavascriptInterface
    fun saveFinish(id: String): String {
        val s = saves.remove(id) ?: return ""
        return try {
            s.out.close()
            s.file?.let { android.media.MediaScannerConnection.scanFile(activity, arrayOf(it.absolutePath), null, null) }
            if (s.uri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) publish(s.uri, s) else s.place
        } catch (e: Exception) {
            lastError = reason(e)
            s.uri?.let { runCatching { activity.contentResolver.delete(it, null, null) } }
            s.file?.delete()
            ""
        }
    }

    @JavascriptInterface
    fun saveAbort(id: String) {
        val s = saves.remove(id) ?: return
        runCatching { s.out.close() }
        s.uri?.let { runCatching { activity.contentResolver.delete(it, null, null) } }
        s.file?.delete()
    }

    @JavascriptInterface
    fun keepScreenOn(on: Boolean) = activity.keepScreenOn(on)

    @JavascriptInterface
    fun linkStart(url: String): String = activity.links.start(url)

    @JavascriptInterface
    fun linkStatus(id: String): String = activity.links.status(id)

    @JavascriptInterface
    fun linkCancel(id: String) = activity.links.cancel(id)

    @JavascriptInterface
    fun linkCleanup(id: String) = activity.links.cleanup(id)

    /** JSON: { status: copying|done|error, total, copied, skipped, message, files: [{ path, name, mime }] }. */
    @JavascriptInterface
    fun sharedStatus(id: String): String = activity.shared.status(id)

    /** Delete the copies of shared photos/videos once the page has imported them. */
    @JavascriptInterface
    fun sharedCleanup(id: String) = activity.shared.cleanup(id)

    companion object {
        const val FOLDER = "Reel Studio"
    }
}
