package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.utils.FakePromise
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class ConfirmPlatformPayDeferredStubTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private val module = StripeSdkModule(context)

  @After
  fun tearDown() {
    module.invalidate()
  }

  @Test
  fun confirmPlatformPayDeferred_resolvesIosOnlyError() {
    val promise = FakePromise()

    module.confirmPlatformPayDeferred(
      JavaOnlyMap(),
      true,
      null,
      promise,
    )

    val error = promise.result?.getMap("error")
    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).isEqualTo(
      "confirmPlatformPayDeferred is only available on iOS.",
    )
  }
}
