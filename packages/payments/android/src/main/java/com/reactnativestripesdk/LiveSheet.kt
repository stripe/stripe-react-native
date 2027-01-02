package com.reactnativestripesdk

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.PaymentSheetErrorType
import com.reactnativestripesdk.utils.createError
import java.lang.ref.WeakReference

internal object LiveSheet {
  const val MESSAGE =
    "Only one Stripe sheet or Embedded Payment Element can be live at a time. " +
      "Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first."
  const val EMBEDDED_LEAVE_WAIT_MS = 1000L

  private var owner: WeakReference<Any>? = null
  private var embedded = false
  private var host: WeakReference<Activity>? = null
  private var view: WeakReference<View>? = null
  private var context: WeakReference<ReactApplicationContext>? = null

  fun error(): WritableMap = createError(PaymentSheetErrorType.Failed.toString(), MESSAGE)

  @Synchronized
  fun tryTakeSheet(newOwner: Any, activity: Activity, reactContext: ReactApplicationContext): Boolean {
    if (isOnScreen()) return false
    owner = WeakReference(newOwner)
    embedded = false
    host = WeakReference(activity)
    view = null
    context = WeakReference(reactContext)
    return true
  }

  @Synchronized
  fun tryTakeEmbedded(newView: View): Boolean {
    if (isOnScreen() && owner?.get() !== newView) return false
    owner = WeakReference(newView)
    embedded = true
    host = null
    view = WeakReference(newView)
    context = null
    return true
  }

  fun takeSheetOrWait(
    newOwner: Any,
    activity: Activity,
    reactContext: ReactApplicationContext,
    onResult: (Boolean) -> Unit,
  ) {
    if (tryTakeSheet(newOwner, activity, reactContext)) return onResult(true)
    if (!isHeldByEmbedded()) return onResult(false)
    Handler(Looper.getMainLooper()).postDelayed(
      { onResult(tryTakeSheet(newOwner, activity, reactContext)) },
      EMBEDDED_LEAVE_WAIT_MS,
    )
  }

  fun takeEmbeddedOrWait(newView: View, onResult: (Boolean) -> Unit) {
    if (tryTakeEmbedded(newView)) return onResult(true)
    if (!isHeldByEmbedded()) return onResult(false)
    Handler(Looper.getMainLooper()).postDelayed(
      { onResult(tryTakeEmbedded(newView)) },
      EMBEDDED_LEAVE_WAIT_MS,
    )
  }

  @Synchronized
  fun isHeldByEmbedded(): Boolean = embedded && isOnScreen()

  @Synchronized
  fun isOnScreen(): Boolean {
    if (owner?.get() == null) return false
    val onScreen =
      if (embedded) {
        view?.get()?.isAttachedToWindow == true
      } else {
        isSheetOnScreen()
      }
    if (!onScreen) reset()
    return onScreen
  }

  private fun isSheetOnScreen(): Boolean {
    val activity = host?.get() ?: return false
    if (activity.isFinishing || activity.isDestroyed) return false
    val current = context?.get()?.currentActivity
    if (current != null && current !== activity) return true
    val lifecycle = (activity as? LifecycleOwner)?.lifecycle ?: return false
    return !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
  }

  @Synchronized
  fun releaseIfOwner(releasingOwner: Any) {
    if (owner?.get() === releasingOwner) reset()
  }

  @Synchronized
  fun reset() {
    owner = null
    embedded = false
    host = null
    view = null
    context = null
  }
}
