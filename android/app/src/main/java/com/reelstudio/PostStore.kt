package com.reelstudio

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** One app a post goes to, and how far it got. */
class PostTarget(
    val platform: String,
    var state: String,
    var message: String = "",
    /** The platform's id for the video (or Instagram's upload), so it is never sent twice. */
    var remoteId: String = "",
    /** YouTube's upload address, to continue an interrupted upload. */
    var session: String = "",
    var tries: Int = 0,
) {
    fun json(): JSONObject = JSONObject()
        .put("platform", platform).put("state", state).put("message", message)
        .put("remoteId", remoteId).put("session", session).put("tries", tries)

    companion object {
        fun from(o: JSONObject) = PostTarget(
            o.getString("platform"), o.getString("state"), o.optString("message"),
            o.optString("remoteId"), o.optString("session"), o.optInt("tries"),
        )
    }
}

class Post(
    val id: String,
    val title: String,
    val caption: String,
    /** When to publish, epoch milliseconds. */
    var at: Long,
    val created: Long,
    /** The video's file name in posts/media. */
    val video: String,
    val madeForKids: Boolean,
    val targets: MutableList<PostTarget>,
) {
    fun target(platform: String) = targets.find { it.platform == platform }

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("title", title).put("caption", caption).put("at", at).put("created", created)
        .put("video", video).put("madeForKids", madeForKids)
        .put("targets", JSONArray().also { a -> targets.forEach { a.put(it.json()) } })

    companion object {
        fun from(o: JSONObject): Post {
            val list = o.getJSONArray("targets")
            return Post(
                o.getString("id"), o.optString("title"), o.optString("caption"), o.getLong("at"), o.optLong("created"),
                o.getString("video"), o.optBoolean("madeForKids"),
                MutableList(list.length()) { PostTarget.from(list.getJSONObject(it)) },
            )
        }
    }
}

/**
 * The posts, in files/posts/posts.json, with each post's video in files/posts/media. The videos are
 * the app's own copies, so deleting a reel or a gallery video never breaks a scheduled post.
 */
class PostStore(context: Context) {
    private val root = File(context.filesDir, "posts").apply { mkdirs() }
    private val index = File(root, "posts.json")
    val media = File(root, "media").apply { mkdirs() }

    fun videoOf(post: Post) = File(media, post.video)

    fun all(): List<Post> = synchronized(LOCK) { read() }

    fun get(id: String): Post? = all().find { it.id == id }

    fun add(post: Post) = synchronized(LOCK) { write(read() + post) }

    /** Change one post and save it. Returns the changed post, or null when it was deleted meanwhile. */
    fun update(id: String, change: (Post) -> Unit): Post? = synchronized(LOCK) {
        val list = read()
        val post = list.find { it.id == id } ?: return null
        change(post)
        write(list)
        post
    }

    fun updateTarget(id: String, platform: String, change: (PostTarget) -> Unit): Post? =
        update(id) { post -> post.target(platform)?.let(change) }

    /** Remove a post, and its video unless another post uses it. */
    fun remove(id: String) {
        synchronized(LOCK) {
            val list = read()
            val post = list.find { it.id == id } ?: return
            val rest = list.filter { it.id != id }
            write(rest)
            if (rest.none { it.video == post.video }) videoOf(post).delete()
        }
    }

    private fun read(): List<Post> {
        if (!index.exists()) return emptyList()
        return runCatching {
            val a = JSONArray(index.readText())
            List(a.length()) { Post.from(a.getJSONObject(it)) }
        }.getOrDefault(emptyList())
    }

    private fun write(list: List<Post>) {
        val tmp = File(root, "posts.json.tmp")
        tmp.writeText(JSONArray().also { a -> list.forEach { a.put(it.json()) } }.toString())
        if (!tmp.renameTo(index)) {
            index.writeText(tmp.readText())
            tmp.delete()
        }
    }

    private companion object {
        val LOCK = Any()
    }
}
