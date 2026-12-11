package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class ConfirmPlatformPayDeferredStubTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private val module = StripePaymentsModule(context)

  @After
  fun tearDown() {
    module.invalidate()
  }

  @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
  @Test
  fun confirmPlatformPayDeferred_resolvesIosOnlyError() =
    runTest {
      val promise = FakePromise()

      module.confirmPlatformPayDeferred(
        JavaOnlyMap(),
        true,
        null,
        promise,
      )

      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      val error = result.getMap("error")
      assertThat(error?.getString("code")).isEqualTo("Failed")
      assertThat(error?.getString("message")).isEqualTo(
        "confirmPlatformPayDeferred is only available on iOS.",
      )
      promise.ensureAllEventsConsumed()
    }
}
