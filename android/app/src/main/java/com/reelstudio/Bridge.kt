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
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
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
    private class Save(val out: OutputStream, val uri: Uri?, val file: File?, val place: String)

    private val saves = ConcurrentHashMap<String, Save>()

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
        val place = if (video) "Saved to your gallery (Movies/$FOLDER)" else "Saved to $folder/$FOLDER"
        return try {
            val id = UUID.randomUUID().toString()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safe)
                    put(MediaStore.MediaColumns.MIME_TYPE, type)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/$FOLDER")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val collection = when {
                    video -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                    audio -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                    else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
                }
                val uri = activity.contentResolver.insert(collection, values) ?: return ""
                val out = activity.contentResolver.openOutputStream(uri) ?: return ""
                saves[id] = Save(out, uri, null, place)
            } else {
                if (activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    activity.runOnUiThread {
                        activity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
                        Toast.makeText(activity, "Allow storage, then tap Save again", Toast.LENGTH_LONG).show()
                    }
                    return ""
                }
                @Suppress("DEPRECATION")
                val dir = File(Environment.getExternalStoragePublicDirectory(folder), FOLDER).apply { mkdirs() }
                var file = File(dir, safe)
                var n = 1
                while (file.exists()) file = File(dir, safe.substringBeforeLast('.') + " ($n)." + safe.substringAfterLast('.', "mp4")).also { n++ }
                saves[id] = Save(FileOutputStream(file), null, file, place)
            }
            id
        } catch (ignored: Exception) {
            ""
        }
    }

    @JavascriptInterface
    fun saveChunk(id: String, base64: String) {
        val s = saves[id] ?: throw IllegalStateException("No save in progress")
        s.out.write(Base64.decode(base64, Base64.DEFAULT))
    }

    @JavascriptInterface
    fun saveFinish(id: String): String {
        val s = saves.remove(id) ?: return ""
        s.out.close()
        if (s.uri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            activity.contentResolver.update(s.uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        }
        s.file?.let { android.media.MediaScannerConnection.scanFile(activity, arrayOf(it.absolutePath), null, null) }
        return s.place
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
