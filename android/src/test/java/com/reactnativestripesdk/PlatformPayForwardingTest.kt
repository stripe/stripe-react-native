package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class PlatformPayForwardingTest {
  @Test
  fun rootConfirmPlatformPayWithoutPaymentsResolvesMissingInit() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.confirmPlatformPay("pi_secret", JavaOnlyMap(), true, promise)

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
  fun rootIsPlatformPaySupportedWithoutPaymentsResolvesFalse() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.isPlatformPaySupported(JavaOnlyMap(), promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    assertThat(resolved?.value).isEqualTo(false)
    module.invalidate()
  }
}
