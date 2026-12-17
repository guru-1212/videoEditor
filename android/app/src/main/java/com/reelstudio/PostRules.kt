package com.reelstudio

/**
 * When each app's post is sent. Plain rules with no Android in them, so they are unit tested.
 *
 * YouTube and Facebook can hold a video and publish it themselves, so it is uploaded at once and
 * the phone may be off at the time. Instagram cannot, so the phone uploads it at the time.
 * WhatsApp Status has no way to post by itself: at the time the user gets a notification.
 */
object PostRules {
    const val YOUTUBE = "youtube"
    const val FACEBOOK = "facebook"
    const val INSTAGRAM = "instagram"
    const val WHATSAPP = "whatsapp"
    val PLATFORMS = listOf(YOUTUBE, FACEBOOK, INSTAGRAM, WHATSAPP)

    /** Waiting to be sent by the app. */
    const val WAITING = "waiting"
    /** Being sent now. */
    const val SENDING = "sending"
    /** Uploaded; the platform publishes it at the time. */
    const val SCHEDULED = "scheduled"
    const val POSTED = "posted"
    /** The user posts this one; they are reminded at the time. */
    const val REMIND = "remind"
    /** The time has come and the user's tap is needed. */
    const val READY = "ready"
    /** The video was handed to the app, where the user presses send. */
    const val OPENED = "opened"
    const val FAILED = "failed"
    /** The phone was off (or the app stopped) for too long to still post it by itself. */
    const val MISSED = "missed"

    const val MINUTE = 60_000L
    private const val NOW_WINDOW = 2 * MINUTE
    /** Facebook only schedules more than 10 minutes and at most 29 days ahead. */
    const val FB_MIN_AHEAD = 11 * MINUTE
    const val FB_MAX_AHEAD = 29L * 24 * 60 * MINUTE
    /** Posting much later than asked would surprise; after this the user decides. */
    const val LATE_LIMIT = 6 * 60 * MINUTE
    const val MAX_TRIES = 5

    enum class Step {
        /** Upload now and let the platform publish it at the time. */
        SCHEDULE,
        /** Upload and publish now. */
        PUBLISH,
        /** Nothing yet: run again at the time. */
        WAIT,
    }

    /** True when the user has to press send: WhatsApp, or an app that isn't connected. */
    fun needsUser(platform: String, connected: Boolean): Boolean = platform == WHATSAPP || !connected

    /** What to do with a connected platform's post when the app gets to run. */
    fun step(platform: String, at: Long, now: Long): Step {
        val ahead = at - now
        if (ahead <= NOW_WINDOW) return Step.PUBLISH
        return when (platform) {
            YOUTUBE -> Step.SCHEDULE
            FACEBOOK -> if (ahead in FB_MIN_AHEAD..FB_MAX_AHEAD) Step.SCHEDULE else Step.WAIT
            else -> Step.WAIT
        }
    }

    fun tooLate(at: Long, now: Long): Boolean = now - at > LATE_LIMIT

    /** States in which the app may still send by itself. */
    fun canSend(state: String): Boolean = state == WAITING || state == SENDING
}
