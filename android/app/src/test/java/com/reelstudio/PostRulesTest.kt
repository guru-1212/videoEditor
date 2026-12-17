package com.reelstudio

import com.reelstudio.PostRules.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PostRulesTest {
    private val now = 1_800_000_000_000L
    private fun inMinutes(m: Long) = now + m * PostRules.MINUTE

    @Test
    fun postNowPublishesEverywhere() {
        for (p in listOf(PostRules.YOUTUBE, PostRules.FACEBOOK, PostRules.INSTAGRAM)) {
            assertEquals(p, Step.PUBLISH, PostRules.step(p, now, now))
            assertEquals(p, Step.PUBLISH, PostRules.step(p, inMinutes(-30), now))
        }
    }

    @Test
    fun youtubeAndFacebookHoldTheVideoThemselves() {
        assertEquals(Step.SCHEDULE, PostRules.step(PostRules.YOUTUBE, inMinutes(5), now))
        assertEquals(Step.SCHEDULE, PostRules.step(PostRules.FACEBOOK, inMinutes(60), now))
        assertEquals(Step.WAIT, PostRules.step(PostRules.INSTAGRAM, inMinutes(60), now))
    }

    @Test
    fun facebookWaitsWhenTheTimeIsOutsideItsLimits() {
        assertEquals(Step.WAIT, PostRules.step(PostRules.FACEBOOK, inMinutes(5), now))
        assertEquals(Step.WAIT, PostRules.step(PostRules.FACEBOOK, inMinutes(30L * 24 * 60), now))
    }

    @Test
    fun whatsAppAndUnconnectedAppsNeedTheUser() {
        assertTrue(PostRules.needsUser(PostRules.WHATSAPP, true))
        assertTrue(PostRules.needsUser(PostRules.YOUTUBE, false))
        assertFalse(PostRules.needsUser(PostRules.INSTAGRAM, true))
    }

    @Test
    fun aVeryLatePostIsLeftToTheUser() {
        assertFalse(PostRules.tooLate(inMinutes(-60), now))
        assertTrue(PostRules.tooLate(inMinutes(-7 * 60), now))
    }

    @Test
    fun finishedPostsAreNeverSentAgain() {
        for (s in listOf(PostRules.SCHEDULED, PostRules.POSTED, PostRules.FAILED, PostRules.MISSED, PostRules.OPENED)) {
            assertFalse(s, PostRules.canSend(s))
        }
        assertTrue(PostRules.canSend(PostRules.WAITING))
    }
}
