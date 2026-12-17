package com.reelstudio

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder

/**
 * Facebook Page Reels and Instagram Reels with the user's own Meta app. The user pastes the app id,
 * app secret and a short-lived token once; they are exchanged for the Page's long-lived token, and
 * only that token is kept.
 */
class Meta(private val secrets: Secrets) {
    class Page(val id: String, val name: String, val token: String, val igId: String, val igName: String)

    val pageName get() = secrets.get(PAGE_NAME)
    val instagramName get() = secrets.get(IG_NAME)
    val facebookConnected get() = secrets.get(TOKEN).isNotEmpty()
    val instagramConnected get() = facebookConnected && secrets.get(IG_ID).isNotEmpty()

    /** The Pages this token can post to, each with its Instagram account when one is linked. */
    fun pages(appId: String, appSecret: String, userToken: String): List<Page> {
        val exchange = Http.get(
            "$GRAPH/oauth/access_token?" + Http.form(
                mapOf("grant_type" to "fb_exchange_token", "client_id" to appId, "client_secret" to appSecret, "fb_exchange_token" to userToken),
            ),
        ).expect("Facebook sign-in")
        val long = exchange.json().getString("access_token")
        val list = Http.get(
            "$GRAPH/me/accounts?fields=" + enc("id,name,access_token,instagram_business_account{id,username}") + "&limit=50&access_token=" + enc(long),
        ).expect("Facebook Pages").json().optJSONArray("data") ?: JSONArray()
        return List(list.length()) {
            val o = list.getJSONObject(it)
            val ig = o.optJSONObject("instagram_business_account")
            Page(o.getString("id"), o.optString("name"), o.getString("access_token"), ig?.optString("id") ?: "", ig?.optString("username") ?: "")
        }
    }

    fun use(page: Page) {
        secrets.put(TOKEN, page.token)
        secrets.put(PAGE_ID, page.id)
        secrets.put(PAGE_NAME, page.name)
        secrets.put(IG_ID, page.igId)
        secrets.put(IG_NAME, page.igName)
    }

    fun signOut() = secrets.remove(TOKEN, PAGE_ID, PAGE_NAME, IG_ID, IG_NAME)

    /**
     * Upload a Reel to the Page and publish it, or schedule it for [publishAt]. The video's id is
     * kept on [target]; a retry first asks Facebook whether that video is already published.
     */
    fun facebook(post: Post, target: PostTarget, video: File, publishAt: Long?, keep: () -> Unit) {
        val token = secrets.get(TOKEN)
        val page = secrets.get(PAGE_ID)
        if (target.remoteId.isNotEmpty() && facebookState(target.remoteId) in listOf("published", "scheduled")) return

        val start = Http.postForm("$GRAPH/$page/video_reels", mapOf("upload_phase" to "start", "access_token" to token)).expect("Facebook").json()
        val id = start.getString("video_id")
        Http.send(
            "POST",
            start.getString("upload_url"),
            mapOf("Authorization" to "OAuth $token", "offset" to "0", "file_size" to video.length().toString(), "Content-Type" to "application/octet-stream"),
            file = video,
        ).expect("Facebook upload")
        target.remoteId = id
        keep()

        val finish = mutableMapOf(
            "upload_phase" to "finish",
            "video_id" to id,
            "video_state" to (if (publishAt == null) "PUBLISHED" else "SCHEDULED"),
            "description" to post.caption,
            "access_token" to token,
        )
        if (post.title.isNotBlank()) finish["title"] = post.title
        if (publishAt != null) finish["scheduled_publish_time"] = (publishAt / 1000).toString()
        Http.postForm("$GRAPH/$page/video_reels", finish).expect("Facebook publish")
    }

    private fun facebookState(videoId: String): String = runCatching {
        Http.get("$GRAPH/$videoId?fields=status", bearer(secrets.get(TOKEN)))
            .json().optJSONObject("status")?.optJSONObject("publishing_phase")?.optString("publish_status") ?: ""
    }.getOrDefault("")

    /** Remove a scheduled or published Page reel. */
    fun deleteFacebook(videoId: String) {
        Http.delete("$GRAPH/$videoId", bearer(secrets.get(TOKEN))).expect("Facebook")
    }

    /**
     * Upload a Reel to Instagram and publish it now (Instagram has no scheduling of its own). The
     * upload's id is kept on [target], so a retry never publishes a second copy.
     */
    fun instagram(post: Post, target: PostTarget, video: File, keep: () -> Unit) {
        val token = secrets.get(TOKEN)
        val account = secrets.get(IG_ID)
        val auth = bearer(token)
        if (target.remoteId.isNotEmpty()) {
            when (container(target.remoteId).optString("status_code")) {
                "PUBLISHED" -> return
                "FINISHED" -> return publish(account, target.remoteId, auth)
                "IN_PROGRESS" -> return publish(account, awaitReady(target.remoteId), auth)
                else -> target.remoteId = ""
            }
        }
        val created = Http.postForm(
            "$GRAPH/$account/media",
            mapOf("media_type" to "REELS", "upload_type" to "resumable", "caption" to post.caption.take(2200), "access_token" to token),
        ).expect("Instagram").json()
        val id = created.getString("id")
        Http.send(
            "POST",
            created.optString("uri").ifBlank { "https://rupload.facebook.com/ig-api-upload/$VERSION/$id" },
            mapOf("Authorization" to "OAuth $token", "offset" to "0", "file_size" to video.length().toString()),
            file = video,
        ).expect("Instagram upload")
        target.remoteId = id
        keep()
        publish(account, awaitReady(id), auth)
    }

    private fun container(id: String): JSONObject =
        Http.get("$GRAPH/$id?fields=status_code,status", bearer(secrets.get(TOKEN))).expect("Instagram").json()

    /** Instagram processes the video before it can be published. */
    private fun awaitReady(id: String): String {
        repeat(30) {
            val o = container(id)
            when (o.optString("status_code")) {
                "FINISHED", "PUBLISHED" -> return id
                "ERROR", "EXPIRED" -> throw PublishError("Instagram could not use the video. ${o.optString("status")}")
            }
            Thread.sleep(10_000)
        }
        throw PublishError("Instagram is still processing the video", retry = true)
    }

    private fun publish(account: String, container: String, auth: Map<String, String>) {
        Http.postForm("$GRAPH/$account/media_publish", mapOf("creation_id" to container), auth).expect("Instagram publish")
    }

    private fun bearer(token: String) = mapOf("Authorization" to "Bearer $token")

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private companion object {
        const val VERSION = "v27.0"
        const val GRAPH = "https://graph.facebook.com/$VERSION"
        const val TOKEN = "meta.page_token"
        const val PAGE_ID = "meta.page_id"
        const val PAGE_NAME = "meta.page_name"
        const val IG_ID = "meta.ig_id"
        const val IG_NAME = "meta.ig_name"
    }
}
