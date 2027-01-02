package com.reactnativestripesdk.connect

import android.webkit.WebView

/**
 * Registers a script that runs before any page script, limited to one origin.
 *
 * Uses reflection because this module doesn't compile against androidx.webkit. The kept names are in
 * `proguard-rules.txt`. Returns null when `DOCUMENT_START_SCRIPT` isn't supported, so the caller can keep the
 * later `injectedJavaScriptBeforeContentLoaded` path.
 */
internal object ConnectDocumentStartScript {
  fun install(
    webView: WebView,
    script: String,
    origin: String,
  ): Any? =
    backend.install(webView, script, origin)

  fun remove(handler: Any?) {
    backend.remove(handler)
  }

  internal interface Backend {
    fun install(
      webView: WebView,
      script: String,
      origin: String,
    ): Any?

    fun remove(handler: Any?)
  }

  internal var backend: Backend = AndroidXBackend

  private object AndroidXBackend : Backend {
    override fun install(
      webView: WebView,
      script: String,
      origin: String,
    ): Any? =
      runCatching {
        val featureClass = Class.forName("androidx.webkit.WebViewFeature")
        val isSupported =
          featureClass
            .getMethod("isFeatureSupported", String::class.java)
            .invoke(null, "DOCUMENT_START_SCRIPT") as Boolean
        if (!isSupported) return null

        Class
          .forName("androidx.webkit.WebViewCompat")
          .getMethod(
            "addDocumentStartJavaScript",
            WebView::class.java,
            String::class.java,
            Set::class.java,
          ).invoke(null, webView, script, setOf(origin))
      }.getOrNull()

    override fun remove(handler: Any?) {
      if (handler == null) return
      runCatching {
        Class.forName("androidx.webkit.ScriptHandler").getMethod("remove").invoke(handler)
      }
    }
  }
}
