package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class UnextractedBankInitTest {
  @Test
  fun verifyMicrodeposits_withNothingInstalled_resolvesFailed() = runTest {
    assertUnextractedResolvesFailed { module, promise ->
      module.verifyMicrodeposits(true, "pi_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectBankAccount_withNothingInstalled_resolvesFailed() = runTest {
    assertUnextractedResolvesFailed { module, promise ->
      module.collectBankAccount(true, "pi_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectBankAccountToken_withNothingInstalled_resolvesFailed() = runTest {
    assertUnextractedResolvesFailed { module, promise ->
      module.collectBankAccountToken("fcsess_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectFinancialConnectionsAccounts_withNothingInstalled_resolvesFailed() = runTest {
    assertUnextractedResolvesFailed { module, promise ->
      module.collectFinancialConnectionsAccounts("fcsess_secret", JavaOnlyMap(), null, promise)
    }
  }

  private suspend fun assertUnextractedResolvesFailed(
    call: suspend (StripeSdkModule, FakePromise) -> Unit,
  ) {
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedCleared = StripeClientHolder.cleared
    setHolderFields(stripe = null, publishableKey = null, stripeAccountId = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    try {
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val module = StripeSdkModule(context)
      try {
        val promise = FakePromise()
        call(module, promise)
        val error = (promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error")
        assertThat(error?.getString("code")).isEqualTo("Failed")
        assertThat(error?.getString("message")).isEqualTo(MISSING_INIT_MESSAGE)
        promise.ensureAllEventsConsumed()
      } finally {
        module.invalidate()
        shadowOf(Looper.getMainLooper()).idle()
        context.destroy()
      }
    } finally {
      setHolderFields(savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    }
  }

  private companion object {
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or " +
        "call installStripeClient before this call."
  }
}
