package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class CheckoutForwardingTest {
  @Test
  fun rootCheckoutMethodWithoutPaymentsRejectsUnavailable() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.createCheckout(JavaOnlyMap.of("clientSecret", "cs_test"), "controller", promise)

    val rejected = promise.rejectCalls.asChannel().tryReceive().getOrNull()
    assertThat(rejected?.code).isEqualTo("Failed")
    assertThat(rejected?.message).isEqualTo("Stripe SDK is unavailable.")
    module.invalidate()
  }
}
