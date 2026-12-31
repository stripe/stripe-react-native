package com.reactnativestripesdk

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.DefaultActivityLifecycleCallbacks
import kotlinx.coroutines.CompletableDeferred

@ReactModule(name = StripePaymentsModule.NAME)
class StripePaymentsModule(
  reactContext: ReactApplicationContext,
) : com.reactnativestripe.payments.NativeStripePaymentsModuleSpec(reactContext) {

  private val application = reactContext.applicationContext as Application
  private var boundClientGeneration = -1

  var cardFieldView: CardFieldView? = null
  var cardFormView: CardFormView? = null
  var composeCompatView: StripeAbstractComposeView.CompatView? = null

  // Root intentCreationCallback, confirmationTokenCreationCallback, and
  // customPaymentMethodResultCallback complete these, because the Embedded
  // view looks up this module after the move.
  var embeddedIntentCreationCallback = CompletableDeferred<ReadableMap>()
  var embeddedConfirmationTokenCreationCallback = CompletableDeferred<ReadableMap>()
  val customPaymentMethodResults = CallbackRegistry<ReadableMap>()
  val eventEmitter: EventEmitterCompat by lazy { EventEmitterCompat(reactApplicationContext) }

  override fun invalidate() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    customPaymentMethodResults.failAll("Stripe SDK was invalidated.")
    super.invalidate()
  }

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  @ReactMethod
  override fun handleURLCallback(url: String, promise: Promise) {
    // Spec method; no URL handler is registered.
    promise.resolve(false)
  }

  // Root StripeSdkModule reads and writes these so Address Sheet and the
  // remaining root payment calls share one recreation flag and web-view guard.
  var isRecreatingReactActivity = false
  var isAuthWebViewActive = false
  private val activityLifecycleCallbacks =
    object : DefaultActivityLifecycleCallbacks() {
      override fun onActivityCreated(
        activity: Activity,
        savedInstanceState: Bundle?,
      ) {
        // Only set flag when ReactActivity is actually being recreated (savedInstanceState != null)
        // savedInstanceState != null means this is a recreation, not first creation
        if (activity is ReactActivity && savedInstanceState != null) {
          isRecreatingReactActivity = true
        }

        val isStripeActivity = activity.javaClass.name.startsWith("com.stripe.android")
        val shouldFinish = isRecreatingReactActivity && isStripeActivity && !isAuthWebViewActive

        if (shouldFinish) {
          activity.finish()
        }

        // Reset flag after finishing Stripe activities
        if (isRecreatingReactActivity && shouldFinish) {
          Handler(Looper.getMainLooper()).post {
            isRecreatingReactActivity = false
          }
        }
      }
    }

  @Synchronized
  fun bindInstalledClient() {
    // A repeated bind for the same client still means initialization finished, so a
    // host recreation observed before this call must not dismiss the next Stripe UI.
    isRecreatingReactActivity = false
    val snapshot = StripeClientHolder.snapshot()
    if (snapshot.cleared) {
      return
    }
    if (boundClientGeneration == snapshot.generation) {
      return
    }
    boundClientGeneration = snapshot.generation
    // Keep the generation check and registration together so two first binds
    // cannot both register the callback.
    preventActivityRecreation()
  }

  /**
   * React native apps do not properly handle activity re-creation so make
   * sure to dismiss any stripe ui when that happens to make sure apps stay
   * in a consistent state.
   *
   * Note that because of some restrictions on some system ui like google
   * pay this might not always work.
   */
  private fun preventActivityRecreation() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    application.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
  }

  fun setupComposeCompatView() {
    val install = {
      composeCompatView = composeCompatView ?: StripeAbstractComposeView.CompatView(
        context = reactApplicationContext
      ).also {
        reactApplicationContext.currentActivity?.findViewById<ViewGroup>(android.R.id.content)?.addView(
          it,
        )
      }
    }
    // View attach copies owners from this dummy view on the UI thread. UiThreadUtil
    // always posts, so install immediately when already on the UI thread.
    if (UiThreadUtil.isOnUiThread()) {
      install()
    } else {
      UiThreadUtil.runOnUiThread(install)
    }
  }

  companion object {
    const val NAME = com.reactnativestripe.payments.NativeStripePaymentsModuleSpec.NAME
  }
}
