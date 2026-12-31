package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.StripeUIManager
import com.stripe.android.Stripe
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(ReactNativeSdkInternal::class)
class StripeSdkModuleHandleNextActionTest {
  @After
  fun tearDown() {
    StripeClientHolder.clear()
  }

  @Test
  fun handleNextActionDestroysAnOpenPaymentSheetManager() {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    try {
      val application = RuntimeEnvironment.getApplication()
      StripeClientHolder.install(
        application,
        Stripe(application, "pk_test_next_action"),
        "pk_test_next_action",
        null,
      )

      val initPromise = FakePromise()
      module.initPaymentSheet(
        JavaOnlyMap.of("merchantDisplayName", "Next action"),
        initPromise,
      )
      shadowOf(Looper.getMainLooper()).idle()

      val manager =
        requireNotNull(
          ReflectionHelpers.getField<PaymentSheetManager?>(paymentsModule, "paymentSheetManager"),
        )
      val managers =
        ReflectionHelpers.getField<MutableList<StripeUIManager>>(paymentsModule, "stripeUIManagers")
      assertThat(managers).contains(manager)

      val nextActionPromise = FakePromise()
      module.handleNextAction("pi_secret", null, nextActionPromise)
      shadowOf(Looper.getMainLooper()).idle()

      assertThat(managers).doesNotContain(manager)
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }
}
