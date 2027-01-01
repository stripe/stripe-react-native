package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class CustomerSheetForwardingTest {
  @Test
  fun rootCustomerSheetMethodWithoutPaymentsResolvesMissingInit() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.presentCustomerSheet(JavaOnlyMap(), promise)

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
  fun rootCustomerSheetRequestCallbackForwardsToPaymentsModule() {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context = forwardingContext({ module }, { paymentsModule })
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    val manager =
      CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), FakePromise())
    val waiter = manager.customerSheetRequests.begin("req_forward")
    ReflectionHelpers.setField(paymentsModule, "customerSheetManager", manager)
    try {
      val promise = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "req_forward", "clientSecret", "seti_secret"),
        promise,
      )
      val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
      val result = resolved?.value as ReadableMap
      assertThat(result.hasKey("error")).isFalse()
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("seti_secret")
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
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
