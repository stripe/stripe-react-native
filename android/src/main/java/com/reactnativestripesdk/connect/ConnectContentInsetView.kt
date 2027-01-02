package com.reactnativestripesdk.connect

import android.annotation.SuppressLint
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.view.ReactViewGroup

/**
 * Reports the top inset passed down to it, which the web view inside it gives the page as its top safe area.
 *
 * Also registers the Connect init script so it runs before the page, once the web view is a child and before
 * JavaScript is told to load the Connect URL. Fabric creates the web view and applies its source before inserting
 * it here, so the first load has to wait for this registration.
 */
@SuppressLint("ViewConstructor")
class ConnectContentInsetView(
  private val reactContext: ThemedReactContext,
) : ReactViewGroup(reactContext) {
  var connectJsOrigin: String? = null
    set(value) {
      field = value
      installDocumentStartScript()
    }
  var injectedObjectScript: String? = null
    set(value) {
      field = value
      installDocumentStartScript()
    }

  private var appliedTop: Float? = null
  private var reportedTop: Float? = null
  private var webView: WebView? = null
  private var documentStartHandler: Any? = null
  private var installedScript: String? = null
  private var didReportReady = false

  init {
    ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
      val top = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()).top
      appliedTop = PixelUtil.toDIPFromPixel(top.toFloat())
      reportContentInset()
      ViewCompat.onApplyWindowInsets(view, insets)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    ViewCompat.requestApplyInsets(this)
    installDocumentStartScript()
  }

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    // Register before the next mount instruction can load the Connect URL.
    installDocumentStartScript()
  }

  override fun onLayout(
    changed: Boolean,
    left: Int,
    top: Int,
    right: Int,
    bottom: Int,
  ) {
    super.onLayout(changed, left, top, right, bottom)
    reportContentInset()
    reportDocumentStartReady()
  }

  internal fun detach() {
    documentStartHandler?.let { ConnectDocumentStartScript.remove(it) }
    documentStartHandler = null
    installedScript = null
    webView = null
  }

  private fun installDocumentStartScript() {
    val found = findWebView(this) ?: return
    val origin = connectJsOrigin ?: return
    val script = injectedObjectScript ?: return
    if (found !== webView || script != installedScript) {
      documentStartHandler?.let { ConnectDocumentStartScript.remove(it) }
      documentStartHandler = ConnectDocumentStartScript.install(found, script, origin)
      webView = found
      installedScript = script
    }
    reportDocumentStartReady()
  }

  private fun reportDocumentStartReady() {
    if (didReportReady) return
    if (webView == null || installedScript == null) return
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return
    dispatcher.dispatchEvent(
      DocumentStartReadyEvent(
        UIManagerHelper.getSurfaceId(reactContext),
        id,
        Arguments.createMap().apply { putBoolean("ready", true) },
      ),
    )
    didReportReady = true
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        findWebView(view.getChildAt(index))?.let { return it }
      }
    }
    return null
  }

  private fun reportContentInset() {
    val top = appliedTop ?: return
    if (top == reportedTop) return
    // Remembered only once sent, so a report made before React can receive it is retried.
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return
    val payload = Arguments.createMap().apply { putDouble("top", top.toDouble()) }
    dispatcher.dispatchEvent(ContentInsetChangeEvent(UIManagerHelper.getSurfaceId(reactContext), id, payload))
    reportedTop = top
  }

  private class ContentInsetChangeEvent(
    surfaceId: Int,
    viewId: Int,
    private val payload: WritableMap,
  ) : Event<ContentInsetChangeEvent>(surfaceId, viewId) {
    override fun getEventName() = EVENT_CONTENT_INSET_CHANGE

    override fun getEventData(): WritableMap = payload
  }

  private class DocumentStartReadyEvent(
    surfaceId: Int,
    viewId: Int,
    private val payload: WritableMap,
  ) : Event<DocumentStartReadyEvent>(surfaceId, viewId) {
    override fun getEventName() = EVENT_DOCUMENT_START_READY

    override fun getEventData(): WritableMap = payload
  }

  companion object {
    const val EVENT_CONTENT_INSET_CHANGE = "onContentInsetChange"
    const val EVENT_DOCUMENT_START_READY = "onDocumentStartReady"
  }
}
