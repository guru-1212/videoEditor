package com.reelstudio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppAssetsTest {
    @Test
    fun rootIsIndex() = assertEquals(listOf("index.html"), AppAssets.candidates(""))

    @Test
    fun pagesMapToHtml() = assertEquals(listOf("projects", "projects.html", "projects/index.html"), AppAssets.candidates("projects"))

    @Test
    fun filesAreServedAsIs() = assertEquals(listOf("_next/static/chunks/a.js"), AppAssets.candidates("_next/static/chunks/a.js"))

    @Test
    fun anyEditorUrlFallsBackToTheEditorPage() {
        assertTrue(AppAssets.candidates("editor/prj_123").last() == "editor/open.html")
        assertEquals(listOf("editor/open", "editor/open.html", "editor/open/index.html"), AppAssets.candidates("editor/open"))
    }

    @Test
    fun segmentPrefetchFiles() {
        assertEquals("projects/__next.!KGFwcCk/projects/__PAGE__.txt", AppAssets.segmentFile("projects/__next.!KGFwcCk.projects.__PAGE__.txt"))
        assertEquals("__next.!KGFwcCk/__PAGE__.txt", AppAssets.segmentFile("__next.!KGFwcCk.__PAGE__.txt"))
        assertEquals("editor/open/__next.editor/\$d\$id/__PAGE__.txt", AppAssets.segmentFile("editor/open/__next.editor.\$d\$id.__PAGE__.txt"))
        assertEquals(null, AppAssets.segmentFile("__next._tree.txt"))
    }

    @Test
    fun noPathTraversal() = assertEquals(emptyList<String>(), AppAssets.candidates("../secret"))

    @Test
    fun mimeTypes() {
        assertEquals("text/javascript", AppAssets.mimeOf("_next/static/a.js"))
        assertEquals("text/html", AppAssets.mimeOf("index.html"))
        assertEquals("font/woff2", AppAssets.mimeOf("fonts/Inter.woff2"))
    }
}
