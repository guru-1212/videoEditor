package com.reelstudio

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Sends posts at their time, with the app closed. An alarm wakes the app at a post's time, and
 * WorkManager does each upload, waits for internet and tries again after failures.
 */
object Posting {
    fun youtube(context: Context) = YouTube(Secrets(context))
    fun meta(context: Context) = Meta(Secrets(context))

    fun connected(context: Context, platform: String): Boolean = when (platform) {
        PostRules.YOUTUBE -> youtube(context).connected
        PostRules.FACEBOOK -> meta(context).facebookConnected
        PostRules.INSTAGRAM -> meta(context).instagramConnected
        else -> false
    }

    fun name(platform: String) = when (platform) {
        PostRules.YOUTUBE -> "YouTube"
        PostRules.FACEBOOK -> "Facebook"
        PostRules.INSTAGRAM -> "Instagram"
        else -> "WhatsApp Status"
    }

    /** Start what can start now and set the alarm for the rest. */
    fun arrange(context: Context, post: Post) {
        post.targets.filter { it.state == PostRules.WAITING }.forEach { enqueue(context, post.id, it.platform) }
        val pending = post.targets.any { it.state == PostRules.WAITING || it.state == PostRules.REMIND }
        if (!pending) return
        if (post.at > System.currentTimeMillis()) setAlarm(context, post) else due(context, post.id)
    }

    /** After a restart or an update: alarms are gone, so set them again and catch up. */
    fun rearm(context: Context) {
        val store = PostStore(context)
        val now = System.currentTimeMillis()
        for (post in store.all()) {
            val pending = post.targets.filter { it.state == PostRules.WAITING || it.state == PostRules.REMIND }
            if (pending.isEmpty()) continue
            if (post.at > now) setAlarm(context, post)
            if (post.at <= now && PostRules.tooLate(post.at, now)) {
                store.update(post.id) { p ->
                    p.targets.filter { it.state == PostRules.WAITING || it.state == PostRules.REMIND }.forEach {
                        it.state = PostRules.MISSED
                        it.message = "The time passed while the phone was off. Post it now?"
                    }
                }
                notify(context, post.id, "A post was missed", "Open Reel Studio to post it now.")
                continue
            }
            // Also uploads the platform schedules itself, which don't wait for the time.
            arrange(context, post)
        }
    }

    /** A post's time has come. */
    fun due(context: Context, postId: String) {
        val store = PostStore(context)
        val post = store.get(postId) ?: return
        val manual = post.targets.filter { it.state == PostRules.REMIND }
        if (manual.isNotEmpty()) {
            store.update(postId) { p ->
                p.targets.filter { it.state == PostRules.REMIND }.forEach {
                    it.state = PostRules.READY
                    it.message = "Tap Share, then press send in ${name(it.platform)}."
                }
            }
            notify(context, postId, "Time to post your reel", "Tap to send it to ${manual.joinToString { name(it.platform) }}.")
        }
        post.targets.filter { it.state == PostRules.WAITING }.forEach { enqueue(context, postId, it.platform) }
    }

    fun enqueue(context: Context, postId: String, platform: String, replace: Boolean = false) {
        val work = OneTimeWorkRequestBuilder<PostWorker>()
            .setInputData(workDataOf("post" to postId, "platform" to platform))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "post-$postId-$platform",
            if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
            work,
        )
    }

    fun cancel(context: Context, post: Post) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        alarms.cancel(alarmIntent(context, post.id))
        post.targets.forEach { WorkManager.getInstance(context).cancelUniqueWork("post-${post.id}-${it.platform}") }
    }

    fun exactAlarmsAllowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun alarmIntent(context: Context, postId: String): PendingIntent = PendingIntent.getBroadcast(
        context,
        postId.hashCode(),
        Intent(context, PostReceiver::class.java).setAction(PostReceiver.DUE).setData(Uri.parse("reelstudio://post/$postId")),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun setAlarm(context: Context, post: Post) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val intent = alarmIntent(context, post.id)
        if (exactAlarmsAllowed(context)) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, post.at, intent)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, post.at, intent)
    }

    private fun channel(context: Context): NotificationManager {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Scheduled posts", NotificationManager.IMPORTANCE_HIGH))
        return manager
    }

    fun notification(context: Context, title: String, text: String): Notification {
        channel(context)
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).putExtra(MainActivity.OPEN_POSTS, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
    }

    fun notify(context: Context, postId: String, title: String, text: String) {
        channel(context).notify(postId.hashCode(), notification(context, title, text))
    }

    /** Send one post to one connected platform. True: try again later. */
    fun send(context: Context, postId: String, platform: String): Boolean {
        val store = PostStore(context)
        val post = store.get(postId) ?: return false
        val target = post.target(platform) ?: return false
        if (!PostRules.canSend(target.state)) return false
        val now = System.currentTimeMillis()
        val step = PostRules.step(platform, post.at, now)
        if (step == PostRules.Step.WAIT) {
            setAlarm(context, post)
            return false
        }
        val publishAt = if (step == PostRules.Step.SCHEDULE) post.at else null

        fun keep() {
            store.updateTarget(postId, platform) {
                it.remoteId = target.remoteId
                it.session = target.session
            }
        }
        store.updateTarget(postId, platform) {
            it.state = PostRules.SENDING
            it.message = "Uploading…"
        }
        return try {
            val video = store.videoOf(post)
            if (!video.exists()) throw PublishError("The video file is missing")
            if (!connected(context, platform)) throw PublishError("${name(platform)} is not connected. Connect it in Accounts.")
            when (platform) {
                PostRules.YOUTUBE -> target.remoteId = youtube(context).upload(post, target, video, publishAt, ::keep)
                PostRules.FACEBOOK -> meta(context).facebook(post, target, video, publishAt, ::keep)
                PostRules.INSTAGRAM -> meta(context).instagram(post, target, video, ::keep)
            }
            store.updateTarget(postId, platform) {
                it.remoteId = target.remoteId
                it.session = ""
                it.state = if (publishAt == null) PostRules.POSTED else PostRules.SCHEDULED
                it.message = if (publishAt == null) "Posted" else "Uploaded. ${name(platform)} publishes it at the time."
            }
            if (publishAt == null) notify(context, "$postId$platform", "Posted to ${name(platform)}", post.title.ifBlank { post.caption.take(60) })
            false
        } catch (e: Exception) {
            val tries = target.tries + 1
            val retry = (e as? PublishError)?.retry == true && tries < PostRules.MAX_TRIES
            store.updateTarget(postId, platform) {
                it.tries = tries
                it.remoteId = target.remoteId
                it.session = target.session
                it.state = if (retry) PostRules.WAITING else PostRules.FAILED
                it.message = (e.message ?: "Could not post") + if (retry) " Trying again." else ""
            }
            if (!retry) notify(context, "$postId$platform", "${name(platform)}: could not post", e.message ?: "Open Reel Studio to retry.")
            retry
        }
    }

    private const val CHANNEL = "posts"
}

class PostWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val post = inputData.getString("post") ?: return@withContext Result.failure()
        val platform = inputData.getString("platform") ?: return@withContext Result.failure()
        if (Posting.send(applicationContext, post, platform)) Result.retry() else Result.success()
    }

    /** Android 11 and older run urgent work as a foreground service with this notice. */
    override suspend fun getForegroundInfo(): ForegroundInfo =
        ForegroundInfo(1, Posting.notification(applicationContext, "Posting your reel", "Uploading…"))
}

/** The alarm at a post's time, and the phone starting or the app being updated. */
class PostReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            DUE -> intent.data?.lastPathSegment?.let { Posting.due(context.applicationContext, it) }
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Posting.rearm(context.applicationContext)
        }
    }

    companion object {
        const val DUE = "com.reelstudio.POST_DUE"
    }
}
