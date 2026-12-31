package com.reelstudio

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader

/**
 * The whole app is the Reel Studio web editor (built with `npm run build:mobile`, packed into
 * assets/web), shown full screen. Everything runs on the phone: there is no server. The internet
 * is used only for downloading a reference reel from a link the user gives, to make a template
 * from it, or posting a reel the user scheduled. Kotlin adds what a web page can't do alone:
 * picking files, saving exports to the gallery, keeping the screen on during an export,
 * downloading those links (LinkDownloads) and posting at a set time (Posting, PostBridge).
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    val links by lazy { LinkDownloads(applicationContext) }
    val shared by lazy { SharedMedia(applicationContext) }

    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val cb = fileCallback
        fileCallback = null
        val data = result.data
        val uris: Array<Uri>? = when {
            result.resultCode != RESULT_OK || data == null -> null
            data.clipData != null -> Array(data.clipData!!.itemCount) { data.clipData!!.getItemAt(it).uri }
            data.data != null -> arrayOf(data.data!!)
            else -> null
        }
        cb?.onReceiveValue(uris)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val loader = WebViewAssetLoader.Builder()
            .setDomain(AppAssets.HOST)
            // Reference reels downloaded from a link, for the page to measure.
            .addPathHandler("/${LinkDownloads.DIR}/", WebViewAssetLoader.InternalStoragePathHandler(this, links.dir))
            // Photos and videos shared to the app from the gallery, for the page to import.
            .addPathHandler("/${SharedMedia.DIR}/", WebViewAssetLoader.InternalStoragePathHandler(this, shared.dir))
            .addPathHandler("/", AppAssets(this))
            .build()

        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0a0a0d"))
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.setSupportZoom(false)
            addJavascriptInterface(Bridge(this@MainActivity), "ReelStudioAndroid")
            addJavascriptInterface(PostBridge(this@MainActivity), "ReelStudioPosts")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == AppAssets.HOST) return false
                    // The app's own download opens in Chrome (not in a GitHub app that also takes these links).
                    if (request.url.path?.endsWith(".apk") == true) {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, request.url).setPackage("com.android.chrome"))
                            return true
                        } catch (ignored: ActivityNotFoundException) {
                            // No Chrome on this phone: any browser will do.
                        }
                    }
                    // Any outside link opens in the phone's browser.
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (ignored: ActivityNotFoundException) {
                    }
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes(params.acceptTypes))
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                    }
                    return try {
                        pickFiles.launch(intent)
                        true
                    } catch (ignored: ActivityNotFoundException) {
                        fileCallback = null
                        false
                    }
                }
            }
        }
        setContentView(web)

        // Android 15 draws apps edge to edge: keep the editor clear of the status bar, the
        // navigation bar and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(web) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        // A share is handled once: not again when Android recreates the screen.
        val page = if (savedInstanceState == null) sharePage(intent) else null
        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        if (page != null) web.loadUrl(page)
        else if (web.url == null) web.loadUrl("https://${AppAssets.HOST}/")
    }

    /** Shared while the app is open: photos/videos from the gallery, or a reel link. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        sharePage(intent)?.let { web.loadUrl(it) }
    }

    /**
     * The page for something shared to the app: photos/videos from the gallery go to the home
     * page, which offers a new reel or a project to add them to; a YouTube / Instagram link goes
     * to Templates, to make a template from that reel.
     */
    private fun sharePage(intent: Intent?): String? {
        // Tapping a post's notification.
        if (intent?.getBooleanExtra(OPEN_POSTS, false) == true) return "https://${AppAssets.HOST}/post?tab=list"
        shared.receive(intent)?.let { return "https://${AppAssets.HOST}/?shared=$it" }
        return sharedLink(intent)?.let { templatePage(it) }
    }

    private fun templatePage(link: String) = "https://${AppAssets.HOST}/templates?link=" + Uri.encode(link)

    private fun sharedLink(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return null
        return Regex("https?://\\S+").find(text)?.value
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    /** Called from the page while an export runs, so the phone doesn't sleep and pause it. */
    fun keepScreenOn(on: Boolean) = runOnUiThread {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    companion object {
        const val OPEN_POSTS = "open_posts"

        /** File-input accept list (such as ".mp3,.mp4,video/any") to MIME types for the system picker. */
        fun mimeTypes(accept: Array<String>?): Array<String> {
            val out = linkedSetOf<String>()
            for (raw in accept.orEmpty().flatMap { it.split(',') }) {
                val a = raw.trim().lowercase()
                when {
                    a.isEmpty() -> {}
                    a.contains('/') -> out.add(a)
                    else -> {
                        val ext = a.removePrefix(".")
                        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: EXTRA_MIME[ext]
                        if (mime != null) out.add(mime)
                        // Gallery apps label files loosely; offer the whole family.
                        when {
                            mime?.startsWith("video/") == true -> out.add("video/*")
                            mime?.startsWith("audio/") == true -> out.add("audio/*")
                            mime?.startsWith("image/") == true -> out.add("image/*")
                        }
                    }
                }
            }
            return if (out.isEmpty()) arrayOf("*/*") else out.toTypedArray()
        }

        private val EXTRA_MIME = mapOf(
            "m4a" to "audio/mp4", "aac" to "audio/aac", "flac" to "audio/flac", "mkv" to "video/x-matroska",
            "mov" to "video/quicktime", "webp" to "image/webp",
        )
    }
}
