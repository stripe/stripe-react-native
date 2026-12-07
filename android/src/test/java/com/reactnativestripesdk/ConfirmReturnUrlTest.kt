package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.model.ConfirmPaymentIntentParams
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class ConfirmReturnUrlTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private lateinit var module: StripeSdkModule
  private var savedStripe: Stripe? = null

  @Before
  fun setUp() {
    savedStripe = StripeClientHolder.stripe
    StripeClientHolder.stripe = mock(Stripe::class.java)
    StripeClientHolder.publishableKey = "pk_test_return_url"
    StripeClientHolder.stripeAccountId = null
    StripeClientHolder.markInstalled()
    PaymentConfiguration.init(context, "pk_test_return_url", null)
    module = StripeSdkModule(context)
  }

  @After
  fun tearDown() {
    module.invalidate()
    StripeClientHolder.stripe = savedStripe
    ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
  }

  @Test
  fun confirmPayment_usesOptionsReturnURL() {
    val params = confirmParams(returnURL = "myapp://safepay")
    assertThat(params.returnUrl).isEqualTo("myapp://safepay")
  }

  @Test
  fun confirmPayment_sendsNoReturnUrlWithoutOptionsReturnURL() {
    val params = confirmParams(returnURL = null)
    assertThat(params.returnUrl.isNullOrEmpty()).isTrue()
  }

  private fun confirmParams(returnURL: String?): ConfirmPaymentIntentParams {
    val promise = FakePromise()
    val options =
      if (returnURL == null) {
        JavaOnlyMap()
      } else {
        readableMapOf("returnURL" to returnURL)
      }
    module.confirmPayment(
      "pi_secret",
      readableMapOf(
        "paymentMethodType" to "Card",
        "paymentMethodData" to
          readableMapOf("paymentMethodId" to "pm_card_visa"),
      ),
      options,
      null,
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    val launcher = ReflectionHelpers.getField<Any>(module, "paymentLauncherManager")
    return ReflectionHelpers.getField(launcher, "confirmPaymentParams")
  }
}
