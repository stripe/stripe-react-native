package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class LinkControllerForwardingTest {
  @Test
  fun rootLinkControllerMethodWithoutPaymentsResolvesMissingInit() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.presentLinkController(promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
      )
    module.invalidate()
  }

  @Test
  fun rootLinkControllerMethodsForwardToPaymentsModule() {
    withInstalledClient("pk_test_forward") {
      lateinit var module: StripeSdkModule
      lateinit var paymentsModule: StripePaymentsModule
      val context = forwardingContext({ module }, { paymentsModule })
      module = StripeSdkModule(context)
      paymentsModule = StripePaymentsModule(context)
      try {
        val promise = FakePromise()
        module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), promise)
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
        val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
        assertThat(result.getMap("error")?.getString("message"))
          .isEqualTo("Activity is not available. Retry this method.")
        assertThat(
          ReflectionHelpers.getField<LinkControllerManager?>(paymentsModule, "linkControllerManager"),
        ).isNull()
      } finally {
        module.invalidate()
        paymentsModule.invalidate()
      }
    }
  }

  private fun forwardingContext(
    module: () -> StripeSdkModule,
    paymentsModule: () -> StripePaymentsModule,
  ): BridgeReactContext =
    object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
        when {
          nativeModuleInterface.isInstance(module()) -> nativeModuleInterface.cast(module())
          nativeModuleInterface.isInstance(paymentsModule()) ->
            nativeModuleInterface.cast(paymentsModule())
          else -> null
        }
    }
}
