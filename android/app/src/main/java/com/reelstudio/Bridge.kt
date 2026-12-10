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
 * Saving streams the exported MP4 in base64 pieces into Movies/Reel Studio.
 */
class Bridge(private val activity: MainActivity) {
    private class Save(val out: OutputStream, val uri: Uri?, val file: File?)

    private val saves = ConcurrentHashMap<String, Save>()

    @JavascriptInterface
    fun saveStart(name: String, mime: String): String {
        val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").ifBlank { "reel.mp4" }
        return try {
            val id = UUID.randomUUID().toString()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, safe)
                    put(MediaStore.Video.Media.MIME_TYPE, mime.ifBlank { "video/mp4" })
                    put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/$FOLDER")
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val uri = activity.contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values) ?: return ""
                val out = activity.contentResolver.openOutputStream(uri) ?: return ""
                saves[id] = Save(out, uri, null)
            } else {
                if (activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    activity.runOnUiThread {
                        activity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
                        Toast.makeText(activity, "Allow storage, then tap Save again", Toast.LENGTH_LONG).show()
                    }
                    return ""
                }
                @Suppress("DEPRECATION")
                val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), FOLDER).apply { mkdirs() }
                var file = File(dir, safe)
                var n = 1
                while (file.exists()) file = File(dir, safe.substringBeforeLast('.') + " ($n)." + safe.substringAfterLast('.', "mp4")).also { n++ }
                saves[id] = Save(FileOutputStream(file), null, file)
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
            activity.contentResolver.update(s.uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
        }
        s.file?.let { android.media.MediaScannerConnection.scanFile(activity, arrayOf(it.absolutePath), null, null) }
        return "Saved to your gallery (Movies/$FOLDER)"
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

    companion object {
        const val FOLDER = "Reel Studio"
    }
}
