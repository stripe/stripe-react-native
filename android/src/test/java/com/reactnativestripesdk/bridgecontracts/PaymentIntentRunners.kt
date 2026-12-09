package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.restorePaymentConfiguration
import com.reactnativestripesdk.savedPaymentConfiguration
import com.reactnativestripesdk.setHolderFields
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.StripeError
import com.stripe.android.core.exception.InvalidRequestException
import kotlinx.coroutines.runBlocking
import org.mockito.Mockito.mock
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

/** Runners for the intent and token calls that reach the Stripe API through the holder `Stripe`. */
internal object PaymentIntentRunners {
  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripePayments.handleNextAction" to { fixture ->
        withFailingStripe { module, promise ->
          module.handleNextAction(
            requireNotNull(fixture.string("paymentIntentClientSecret")),
            fixture.string("returnURL"),
            fixture.map("client"),
            promise,
          )
        }
      },
      "StripePayments.handleNextActionForSetup" to { fixture ->
        withFailingStripe { module, promise ->
          module.handleNextActionForSetup(
            requireNotNull(fixture.string("setupIntentClientSecret")),
            fixture.string("returnURL"),
            fixture.map("client"),
            promise,
          )
        }
      },
      "StripePayments.retrievePaymentIntent" to { fixture ->
        withFailingStripe { module, promise ->
          module.retrievePaymentIntent(requireNotNull(fixture.string("clientSecret")), fixture.map("client"), promise)
        }
      },
      "StripePayments.retrieveSetupIntent" to { fixture ->
        withFailingStripe { module, promise ->
          module.retrieveSetupIntent(requireNotNull(fixture.string("clientSecret")), fixture.map("client"), promise)
        }
      },
      "StripePayments.createTokenForCVCUpdate" to { fixture ->
        withFailingStripe { module, promise ->
          module.createTokenForCVCUpdate(requireNotNull(fixture.string("cvc")), fixture.map("client"), promise)
        }
      },
    )

  /**
   * Installs [BridgeRunners.PUBLISHABLE_KEY] with a holder `Stripe` whose API calls fail with the error the iOS
   * runners' stubbed API answers, and waits for the promise, which may settle off the main thread.
   */
  private fun withFailingStripe(call: (StripePaymentsModule, FakePromise) -> Unit): BridgeObservation {
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedGeneration = StripeClientHolder.generation
    val savedCleared = StripeClientHolder.cleared
    val context = RuntimeEnvironment.getApplication()
    val savedConfiguration = savedPaymentConfiguration(context)
    val failure =
      InvalidRequestException(
        StripeError("invalid_request_error", "Bridge contract stub", null, null, null, null, null, null),
        "req_bridge",
        400,
        "Bridge contract stub",
        null,
      )
    StripeClientHolder.install(
      context,
      mock(Stripe::class.java) { invocation ->
        val callback = invocation.arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull() ?: throw failure
        callback.onError(failure)
        null
      },
      BridgeRunners.PUBLISHABLE_KEY,
      null,
    )
    val reactContext = BridgeReactContext(context)
    val module = StripePaymentsModule(reactContext)
    val promise = FakePromise()
    try {
      call(module, promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to runBlocking { promise.resolveCalls.awaitItem().value }))
    } finally {
      module.invalidate()
      setHolderFields(savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }
}
