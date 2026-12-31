package com.reactnativestripesdk

import android.content.Intent
import android.os.Bundle
import android.util.Log
import android.view.MotionEvent
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.LifecycleState
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.lang.ref.WeakReference

/**
 * A transparent activity that is launched when the Payment Element requests the
 * `confirmCustomPaymentMethodCallback`.
 *
 * Its only purpose is to bring the app back to the foreground (the Stripe
 * SDK launches its own proxy activity which pauses the host React Native
 * activity). Having a React (transparent) activity on top ensures that React
 * Native can display UI elements such as `Alert` dialogs coming from
 * JavaScript.
 *
 * The activity uses a translucent theme to minimize visibility and is excluded
 * from recents, though it may still be briefly visible to the end-user during
 * certain operations.
 */
class CustomPaymentMethodActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Disable the transition animation to make it truly invisible
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)
    super.onCreate(savedInstanceState)
  }

  override fun getMainComponentName(): String? {
    // We don't want to mount another React Native root – returning null is
    // enough to make ReactActivity skip loading a JS component while still
    // hooking into the lifecycle so that ReactContext is aware of this
    // activity.
    return null
  }

  override fun onTouchEvent(event: MotionEvent?): Boolean {
    // Ensure touch events are properly handled by React Native
    return super.onTouchEvent(event)
  }

  override fun dispatchTouchEvent(event: MotionEvent?): Boolean {
    // Ensure touch events are properly dispatched to React Native
    return super.dispatchTouchEvent(event)
  }

  override fun onResume() {
    super.onResume()
    // Ensure the activity is properly focused for touch events
    currentFocus?.requestFocus()
  }

  override fun finish() {
    super.finish()
    // Disable the exit animation as well
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)

    // Clear the weak reference when finished
    if (currentActivityRef?.get() == this) {
      currentActivityRef = null
    }
  }

  companion object {
    @Volatile
    private var currentActivityRef: WeakReference<CustomPaymentMethodActivity>? = null

    private const val RESUME_TIMEOUT_MS = 5_000L
    private const val RESUME_POLL_INTERVAL_MS = 10L

    /**
     * Starts the activity and waits until React Native uses it as the current activity. Before
     * that, an `Alert` from JavaScript would open on the app's own activity, behind Stripe's UI.
     * Returns anyway if the activity can't start or doesn't resume in time.
     */
    @Suppress("TooGenericExceptionCaught")
    internal suspend fun startAndAwaitResume(context: ReactApplicationContext) {
      try {
        val intent =
          Intent(context, CustomPaymentMethodActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
          }
        context.startActivity(intent)
      } catch (e: Exception) {
        Log.e("StripeReactNative", "Failed to start CustomPaymentMethodActivity", e)
        return
      }

      withTimeoutOrNull(RESUME_TIMEOUT_MS) {
        while (!isResumedIn(context)) {
          delay(RESUME_POLL_INTERVAL_MS)
        }
      }
    }

    private fun isResumedIn(context: ReactApplicationContext): Boolean {
      val activity = context.currentActivity
      // An activity from an earlier confirmation can still be current while it finishes.
      return activity is CustomPaymentMethodActivity &&
        !activity.isFinishing &&
        context.lifecycleState == LifecycleState.RESUMED
    }

    fun finishCurrent() {
      currentActivityRef?.get()?.let { activity ->
        activity.runOnUiThread {
          activity.finish()
        }
      }
    }
  }

  override fun onStart() {
    super.onStart()
    currentActivityRef = WeakReference(this)
  }
}
