package com.reelstudio

import android.content.Context
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import com.yausername.youtubedl_android.YoutubeDLRequest
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Downloads a reel from a YouTube / Instagram link with yt-dlp (youtubedl-android), only so the
 * page can measure how it is edited and make a template from it. Files go to cache/dl, are served
 * to the page at /dl/<name> (see MainActivity) and are deleted when the page is done with them.
 *
 * No ffmpeg: a site that gives the picture and the sound as separate files gets both downloaded
 * separately (the page measures them apart anyway).
 */
class LinkDownloads(private val context: Context) {
    private class Job(val id: String) {
        @Volatile var status = "starting"
        @Volatile var progress = 0f
        @Volatile var message = "Getting the downloader ready"
        @Volatile var title = ""
        @Volatile var video: String? = null
        @Volatile var audio: String? = null
        @Volatile var canceled = false
    }

    private val jobs = ConcurrentHashMap<String, Job>()
    private val pool = Executors.newSingleThreadExecutor()
    @Volatile private var ready = false
    @Volatile private var updated = false

    val dir: File
        get() = File(context.cacheDir, DIR).apply { mkdirs() }

    init {
        // Leftovers from an earlier run.
        pool.execute { dir.listFiles()?.forEach { it.delete() } }
    }

    fun start(url: String): String {
        val id = UUID.randomUUID().toString().replace("-", "").take(12)
        val job = Job(id)
        jobs[id] = job
        pool.execute { run(job, url.trim()) }
        return id
    }

    fun status(id: String): String {
        val j = jobs[id] ?: return JSONObject().put("status", "error").put("message", "This download is gone. Try again.").toString()
        return JSONObject()
            .put("status", j.status)
            .put("progress", j.progress.toDouble())
            .put("message", j.message)
            .put("title", j.title)
            .put("video", j.video?.let { "/$DIR/$it" } ?: JSONObject.NULL)
            .put("audio", j.audio?.let { "/$DIR/$it" } ?: JSONObject.NULL)
            .toString()
    }

    fun cancel(id: String) {
        val j = jobs[id] ?: return
        j.canceled = true
        runCatching { YoutubeDL.getInstance().destroyProcessById(id) }
        runCatching { YoutubeDL.getInstance().destroyProcessById("$id-a") }
    }

    fun cleanup(id: String) {
        cancel(id)
        jobs.remove(id)
        dir.listFiles { f -> f.name.startsWith(id) }?.forEach { it.delete() }
    }

    private fun run(job: Job, url: String) {
        try {
            if (!ready) {
                job.message = "Getting the downloader ready (the first time takes a moment)"
                YoutubeDL.getInstance().init(context.applicationContext)
                ready = true
            }
            try {
                download(job, url)
            } catch (e: YoutubeDL.CanceledException) {
                throw e
            } catch (e: Exception) {
                if (job.canceled || updated || !worthUpdating(e)) throw e
                // Sites change often and yt-dlp follows: update it once, then try again.
                job.status = "updating"
                job.message = "Updating the downloader"
                updated = true
                runCatching { YoutubeDL.getInstance().updateYoutubeDL(context.applicationContext, YoutubeDL.UpdateChannel.STABLE) }
                download(job, url)
            }
            job.progress = 1f
            job.message = "Downloaded"
            job.status = "done"
        } catch (e: Throwable) {
            job.status = if (job.canceled || e is YoutubeDL.CanceledException || e is InterruptedException) "canceled" else "error"
            job.message = friendly(e)
            dir.listFiles { f -> f.name.startsWith(job.id) }?.forEach { it.delete() }
        }
    }

    private fun download(job: Job, url: String) {
        dir.listFiles { f -> f.name.startsWith(job.id) }?.forEach { it.delete() }
        job.status = "downloading"
        job.message = "Downloading the video"
        try {
            // One file with picture and sound; 720p at most is plenty to measure the editing.
            fetch(job, url, job.id, "b[height<=720][ext=mp4]/b[height<=720]/b", 0f, 1f)
            job.video = fileFor(job.id)
        } catch (e: YoutubeDLException) {
            if (job.canceled || !(e.message ?: "").contains("format", ignoreCase = true)) throw e
            // Picture and sound only as separate files.
            fetch(job, url, "${job.id}.v", "bv*[height<=720][ext=mp4]/bv*[height<=720]/bv*", 0f, 0.7f)
            job.video = fileFor("${job.id}.v")
            runCatching {
                fetch(job, url, "${job.id}.a", "ba[ext=m4a]/ba", 0.7f, 0.3f, "${job.id}-a")
                job.audio = fileFor("${job.id}.a")
            }
        }
        if (job.video == null) throw YoutubeDLException("The download finished without a video file.")
        job.title = runCatching { File(dir, "${job.id}.title.txt").readText().trim().lines().firstOrNull().orEmpty() }.getOrDefault("")
    }

    private fun fetch(job: Job, url: String, name: String, format: String, from: Float, span: Float, processId: String = job.id) {
        val req = YoutubeDLRequest(url)
        req.addOption("--no-playlist")
        req.addOption("--no-part")
        req.addOption("--no-mtime")
        req.addOption("--max-filesize", "300M")
        req.addOption("-f", format)
        req.addOption("-o", File(dir, "$name.%(ext)s").absolutePath)
        req.addCommands(listOf("--print-to-file", "after_move:%(title)s", File(dir, "${job.id}.title.txt").absolutePath))
        YoutubeDL.getInstance().execute(req, processId) { progress, _, _ ->
            if (progress >= 0) job.progress = from + span * (progress / 100f).coerceIn(0f, 1f)
        }
    }

    /** The downloaded file named "<name>.<ext>" (not the title file). */
    private fun fileFor(name: String): String? =
        dir.listFiles { f -> f.name.startsWith("$name.") && !f.name.endsWith(".txt") && f.length() > 0 }
            ?.filter { f -> f.name.removePrefix("$name.").none { it == '.' } }
            ?.maxByOrNull { it.length() }
            ?.name

    private fun worthUpdating(e: Throwable): Boolean {
        val m = (e.message ?: "").lowercase()
        return !(m.contains("unable to resolve host") || m.contains("network is unreachable") || m.contains("unsupported url") || m.contains("larger than max-filesize"))
    }

    private fun friendly(e: Throwable): String {
        if (e is YoutubeDL.CanceledException || e is InterruptedException) return "Cancelled"
        val raw = (e.message ?: e.toString()).trim()
        val m = raw.lowercase()
        return when {
            m.contains("unable to resolve host") || m.contains("network is unreachable") || m.contains("timed out") ->
                "No internet connection. Connect and try again, or pick a saved video."
            m.contains("unsupported url") -> "This link isn't supported. Use a YouTube or Instagram link, or pick a saved video."
            m.contains("larger than max-filesize") -> "This video is too big. Use a short reel, or pick a saved video."
            m.contains("private") || m.contains("login") || m.contains("log in") || m.contains("sign in") || m.contains("cookies") || m.contains("age") && m.contains("confirm") ->
                "This video needs a login (private, age-limited, or the site asked to sign in). Save the video to your phone and pick it instead."
            else -> "Couldn't download this link. Save the video to your phone and pick it instead. (" + raw.lines().lastOrNull { it.isNotBlank() }.orEmpty().take(160) + ")"
        }
    }

    companion object {
        const val DIR = "dl"
    }
}
