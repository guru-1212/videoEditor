package com.reelstudio

import android.content.Context
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.FileNotFoundException

/**
 * Serves the static web build from assets/web at https://appassets.androidplatform.net/.
 * Maps page URLs the way a static host would: "/" → index.html, "/projects" → projects.html,
 * and any "/editor/<something>" → the one editor page.
 */
class AppAssets(private val context: Context) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val clean = path.substringBefore('?').substringBefore('#').trimStart('/')
        for (candidate in candidates(clean)) {
            val stream = try {
                context.assets.open("web/$candidate")
            } catch (ignored: FileNotFoundException) {
                continue
            } catch (ignored: java.io.IOException) {
                continue
            }
            val res = WebResourceResponse(mimeOf(candidate), if (isText(candidate)) "utf-8" else null, stream)
            // Next.js build files have content hashes in their names: safe to cache.
            if (candidate.startsWith("_next/static/")) res.responseHeaders = mapOf("Cache-Control" to "public, max-age=31536000, immutable")
            return res
        }
        return null
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"

        fun candidates(p: String): List<String> {
            if (p.contains("..")) return emptyList()
            if (p.isEmpty()) return listOf("index.html")
            val out = mutableListOf<String>()
            if (p.endsWith("/")) out += "${p}index.html"
            else {
                out += p
                if (!p.substringAfterLast('/').contains('.')) out += listOf("$p.html", "$p/index.html")
            }
            segmentFile(p)?.let { out += it }
            if (p.startsWith("editor/") && !p.startsWith("editor/open")) out += "editor/open.html"
            return out
        }

        /**
         * Next.js asks for route-segment prefetch files as ".../__next.A.B.__PAGE__.txt"; the static
         * build stores them as ".../__next.A/B/__PAGE__.txt".
         */
        fun segmentFile(p: String): String? {
            val dir = p.substringBeforeLast('/', "")
            val name = p.substringAfterLast('/')
            if (!name.startsWith("__next.") || !name.endsWith(".txt")) return null
            val parts = name.removeSuffix(".txt").split('.')
            if (parts.size < 3) return null
            val file = "__next." + parts[1] + "/" + parts.drop(2).joinToString("/") + ".txt"
            return if (dir.isEmpty()) file else "$dir/$file"
        }

        fun mimeOf(p: String): String = when (p.substringAfterLast('.', "").lowercase()) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "txt" -> "text/plain"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "wasm" -> "application/wasm"
            "mp4" -> "video/mp4"
            "mp3" -> "audio/mpeg"
            else -> "application/octet-stream"
        }

        private fun isText(p: String) = mimeOf(p).let { it.startsWith("text/") || it == "application/json" || it == "image/svg+xml" }
    }
}
