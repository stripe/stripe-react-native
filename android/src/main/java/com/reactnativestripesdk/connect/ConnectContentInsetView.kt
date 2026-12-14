package com.reactnativestripesdk.connect

import android.annotation.SuppressLint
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
 */
@SuppressLint("ViewConstructor")
class ConnectContentInsetView(
  private val reactContext: ThemedReactContext,
) : ReactViewGroup(reactContext) {
  private var appliedTop: Float? = null
  private var reportedTop: Float? = null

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

  companion object {
    const val EVENT_CONTENT_INSET_CHANGE = "onContentInsetChange"
  }
}
