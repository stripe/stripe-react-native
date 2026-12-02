package com.reactnativestripesdk.connect

import android.annotation.SuppressLint
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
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
 * Reports where the web view inside it puts the page's top, and the window's top system bar inset as a guess at the
 * page's own top padding until the page reports it.
 */
@SuppressLint("ViewConstructor")
class ConnectContentInsetView(
  private val reactContext: ThemedReactContext,
) : ReactViewGroup(reactContext) {
  private var reportedTop: Float? = null
  private var reportedContentOffset: Float? = null

  // The web view is added deep in this view's subtree without changing this view's own layout.
  private val globalLayoutListener = ViewTreeObserver.OnGlobalLayoutListener { reportContentInset() }

  init {
    ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
      post { reportContentInset() }
      ViewCompat.onApplyWindowInsets(view, insets)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnGlobalLayoutListener(globalLayoutListener)
    reportContentInset()
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnGlobalLayoutListener(globalLayoutListener)
    super.onDetachedFromWindow()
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
  }

  private fun reportContentInset() {
    val insets = ViewCompat.getRootWindowInsets(this) ?: return
    val topPixels =
      insets
        .getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
        .top
    val contentOffset = findWebView(this)?.let { PixelUtil.toDIPFromPixel(topWithin(it).toFloat()) } ?: -1f
    val top = maxOf(contentOffset, 0f) + PixelUtil.toDIPFromPixel(topPixels.toFloat())
    if (top == reportedTop && contentOffset == reportedContentOffset) return
    // Remembered only once sent, so a report made before React can receive it is retried.
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return
    val payload =
      Arguments.createMap().apply {
        putDouble("top", top.toDouble())
        putDouble("contentOffset", contentOffset.toDouble())
      }
    dispatcher.dispatchEvent(ContentInsetChangeEvent(UIManagerHelper.getSurfaceId(reactContext), id, payload))
    reportedTop = top
    reportedContentOffset = contentOffset
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view !is ViewGroup) return null
    for (index in 0 until view.childCount) {
      findWebView(view.getChildAt(index))?.let { return it }
    }
    return null
  }

  private fun topWithin(descendant: View): Int {
    var top = 0
    var current: View? = descendant
    while (current != null && current !== this) {
      top += current.top
      current = current.parent as? View
    }
    return top
  }

  private class ContentInsetChangeEvent(
    surfaceId: Int,
    viewId: Int,
    private val payload: WritableMap,
  ) : Event<ContentInsetChangeEvent>(surfaceId, viewId) {
    override fun getEventName() = EVENT_CONTENT_INSET_CHANGE

    override fun getEventData(): WritableMap = payload
  }

  companion object {
    const val EVENT_CONTENT_INSET_CHANGE = "onContentInsetChange"
  }
}
