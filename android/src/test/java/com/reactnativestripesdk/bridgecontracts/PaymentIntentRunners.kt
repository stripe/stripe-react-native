package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.StripeSdkModule
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.StripeError
import com.stripe.android.core.exception.InvalidRequestException
import kotlinx.coroutines.runBlocking
import org.mockito.Mockito.mock
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** Runners for the intent and token calls that reach the Stripe API through the holder `Stripe`. */
internal object PaymentIntentRunners {
  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.handleNextAction" to { fixture ->
        withFailingStripe { module, promise ->
          module.handleNextAction(
            requireNotNull(fixture.string("paymentIntentClientSecret")),
            fixture.string("returnURL"),
            fixture.map("client"),
            promise,
          )
        }
      },
      "StripeSdk.handleNextActionForSetup" to { fixture ->
        withFailingStripe { module, promise ->
          module.handleNextActionForSetup(
            requireNotNull(fixture.string("setupIntentClientSecret")),
            fixture.string("returnURL"),
            fixture.map("client"),
            promise,
          )
        }
      },
      "StripeSdk.retrievePaymentIntent" to { fixture ->
        withFailingStripe { module, promise ->
          module.retrievePaymentIntent(requireNotNull(fixture.string("clientSecret")), fixture.map("client"), promise)
        }
      },
      "StripeSdk.retrieveSetupIntent" to { fixture ->
        withFailingStripe { module, promise ->
          module.retrieveSetupIntent(requireNotNull(fixture.string("clientSecret")), fixture.map("client"), promise)
        }
      },
      "StripeSdk.createTokenForCVCUpdate" to { fixture ->
        withFailingStripe { module, promise ->
          module.createTokenForCVCUpdate(requireNotNull(fixture.string("cvc")), fixture.map("client"), promise)
        }
      },
    )

  /**
   * Installs [BridgeRunners.PUBLISHABLE_KEY] with a holder `Stripe` whose API calls fail with the error the iOS
   * runners' stubbed API answers, and waits for the promise, which may settle off the main thread.
   */
  private fun withFailingStripe(call: (StripeSdkModule, FakePromise) -> Unit): BridgeObservation {
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val failure =
      InvalidRequestException(
        StripeError("invalid_request_error", "Bridge contract stub", null, null, null, null, null, null),
        "req_bridge",
        400,
        "Bridge contract stub",
        null,
      )
    StripeClientHolder.stripe =
      mock(Stripe::class.java) { invocation ->
        val callback = invocation.arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull() ?: throw failure
        callback.onError(failure)
        null
      }
    StripeClientHolder.publishableKey = BridgeRunners.PUBLISHABLE_KEY
    StripeClientHolder.stripeAccountId = null
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      call(module, promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to runBlocking { promise.resolveCalls.awaitItem().value }))
    } finally {
      module.invalidate()
      StripeClientHolder.stripe = savedStripe
      StripeClientHolder.publishableKey = savedKey
      StripeClientHolder.stripeAccountId = savedAccount
    }
  }
}
