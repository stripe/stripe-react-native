package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripePaymentsModuleHeadlessTest {
  @After
  fun tearDownHeadlessModule() {
    StripeClientHolder.clear()
  }

  @Test
  fun confirmPayment_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.confirmPayment("pi_secret", null, null, null, promise)
    }
  }

  @Test
  fun confirmSetupIntent_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.confirmSetupIntent("seti_secret", JavaOnlyMap(), JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun handleNextAction_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.handleNextAction("pi_secret", null, null, promise)
    }
  }

  @Test
  fun handleNextActionForSetup_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.handleNextActionForSetup("seti_secret", null, null, promise)
    }
  }

  @Test
  fun retrievePaymentIntent_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.retrievePaymentIntent("pi_secret", null, promise)
    }
  }

  @Test
  fun retrieveSetupIntent_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.retrieveSetupIntent("seti_secret", null, promise)
    }
  }

  @Test
  fun createPaymentMethod_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.createPaymentMethod(
        JavaOnlyMap.of("paymentMethodType", "Ideal"),
        JavaOnlyMap(),
        null,
        promise,
      )
    }
  }

  @Test
  fun createTokenForCVCUpdate_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.createTokenForCVCUpdate("123", null, promise)
    }
  }

  private suspend fun assertNothingInstalledResolvesFailed(
    call: (StripePaymentsModule, FakePromise) -> Unit,
  ) {
    StripeClientHolder.clear()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    try {
      val promise = FakePromise()
      call(module, promise)
      val error = (promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error")
      assertThat(error?.getString("code")).isEqualTo("Failed")
      assertThat(error?.getString("message")).isEqualTo(MISSING_INIT_MESSAGE)
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
      context.destroy()
    }
  }

  private companion object {
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or " +
        "call installStripeClient before this call."
  }
}
