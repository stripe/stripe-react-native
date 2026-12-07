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
import com.stripe.android.model.ConfirmSetupIntentParams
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
    val params = confirmPaymentParams(returnURL = "myapp://safepay")
    assertThat(params.returnUrl).isEqualTo("myapp://safepay")
  }

  @Test
  fun confirmPayment_sendsNoReturnUrlWithoutOptionsReturnURL() {
    val params = confirmPaymentParams(returnURL = null)
    assertThat(params.returnUrl.isNullOrEmpty()).isTrue()
  }

  @Test
  fun confirmSetupIntent_usesOptionsReturnURL() {
    val params = confirmSetupParams(returnURL = "myapp://setup-return")
    assertThat(params.returnUrl).isEqualTo("myapp://setup-return")
  }

  @Test
  fun confirmSetupIntent_sendsNoReturnUrlWithoutOptionsReturnURL() {
    val params = confirmSetupParams(returnURL = null)
    assertThat(params.returnUrl.isNullOrEmpty()).isTrue()
  }

  private fun confirmPaymentParams(returnURL: String?): ConfirmPaymentIntentParams {
    val promise = FakePromise()
    module.confirmPayment(
      "pi_secret",
      readableMapOf(
        "paymentMethodType" to "Card",
        "paymentMethodData" to
          readableMapOf("paymentMethodId" to "pm_card_visa"),
      ),
      options(returnURL),
      null,
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    val launcher = ReflectionHelpers.getField<Any>(module, "paymentLauncherManager")
    return ReflectionHelpers.getField(launcher, "confirmPaymentParams")
  }

  private fun confirmSetupParams(returnURL: String?): ConfirmSetupIntentParams {
    val promise = FakePromise()
    module.confirmSetupIntent(
      "seti_secret",
      readableMapOf(
        "paymentMethodType" to "Card",
        "paymentMethodData" to
          readableMapOf("paymentMethodId" to "pm_card_visa"),
      ),
      options(returnURL),
      null,
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    val launcher = ReflectionHelpers.getField<Any>(module, "paymentLauncherManager")
    return ReflectionHelpers.getField(launcher, "confirmSetupParams")
  }

  private fun options(returnURL: String?) =
    if (returnURL == null) {
      JavaOnlyMap()
    } else {
      readableMapOf("returnURL" to returnURL)
    }
}
