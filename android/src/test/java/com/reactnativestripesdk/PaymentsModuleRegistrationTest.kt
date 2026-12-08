package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.Promise
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.payments.StripePaymentsPackage
import com.reactnativestripe.payments.paymentsModule
import com.reactnativestripe.payments.paymentsModuleInfos
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoMoreInteractions
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class PaymentsModuleRegistrationTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun aPaymentsInstallPublishesStripePayments() {
    assertThat(paymentsModule("StripePayments", context))
      .isInstanceOf(StripePaymentsModule::class.java)
    assertThat(paymentsModule("UnknownPaymentsModule", context)).isNull()
    assertThat(paymentsModule("StripeUnextracted", context)).isNull()

    val infos = paymentsModuleInfos()
    assertThat(infos.keys).containsExactly("StripePayments")
    val info = infos.getValue("StripePayments")
    assertThat(info.name).isEqualTo("StripePayments")
    assertThat(info.className).isEqualTo(StripePaymentsModule::class.java.name)
    assertThat(info.isTurboModule).isTrue()
    assertThat(info.canOverrideExistingModule).isFalse()
  }

  @Test
  @Suppress("LongMethod")
  fun theUnextractedModuleDoesNotUseStripePayments() {
    val payments = paymentsModuleInfos().getValue("StripePayments")
    val unextracted =
      StripeSdkPackage()
        .getReactModuleInfoProvider()
        .getReactModuleInfos()
        .getValue(StripeSdkModule.NAME)

    assertThat(payments.name).isEqualTo("StripePayments")
    assertThat(unextracted.name).isEqualTo("StripeUnextracted")
    assertThat(unextracted.name).isNotEqualTo(payments.name)
    assertThat(payments.canOverrideExistingModule).isFalse()
    val paymentsMethods = StripePaymentsModule::class.java.declaredMethods.map { it.name }
    assertThat(paymentsMethods)
      .containsAtLeast(
        "confirmPayment",
        "confirmSetupIntent",
        "createPaymentMethod",
        "initPaymentSheet",
        "presentPaymentSheet",
        "createToken",
        "handleNextAction",
        "initCustomerSheet",
        "createEmbeddedPaymentElement",
        "createCheckout",
        "initLinkController",
        "confirmPlatformPay",
        "handleURLCallback",
        "retrievePaymentIntent",
        "confirmPaymentSheetPayment",
        "handleNextActionForSetup",
        "presentCustomerSheet",
        "confirmCheckout",
      )
    val unextractedMethods = StripeSdkModule::class.java.declaredMethods.map { it.name }
    for (method in listOf(
      "confirmPayment",
      "confirmSetupIntent",
      "createPaymentMethod",
      "initPaymentSheet",
      "presentPaymentSheet",
      "createToken",
      "handleNextAction",
      "initCustomerSheet",
      "createEmbeddedPaymentElement",
      "createCheckout",
      "initLinkController",
      "confirmPlatformPay",
      "handleURLCallback",
      "retrievePaymentIntent",
      "confirmPaymentSheetPayment",
      "handleNextActionForSetup",
      "presentCustomerSheet",
      "confirmCheckout",
    )) {
      assertThat(unextractedMethods).doesNotContain(method)
    }
    val unextractedStay = listOf(
      "collectBankAccount",
      "canAddCardToWallet",
      "isCardInWallet",
      "openAuthenticatedWebView",
      "downloadAndShareFile",
    )
    assertThat(unextractedMethods).containsAtLeastElementsIn(unextractedStay)
    for (method in unextractedStay) {
      assertThat(paymentsMethods).doesNotContain(method)
    }
    val paymentViews = listOf(
      "CardField",
      "CardForm",
      "AuBECSDebitForm",
      "GooglePayButton",
      "AddressSheetView",
      "EmbeddedPaymentElementView",
      "PaymentMethodMessagingElementView",
      "CheckoutPaymentElementView",
      "CheckoutCurrencySelectorElementView",
      "CheckoutExpressCheckoutElementView",
      "StripeContainer",
    )
    val paymentsPackage = StripePaymentsPackage()
    assertThat(paymentsPackage.createViewManagers(context).map { it.name })
      .containsExactlyElementsIn(paymentViews)
    val unextractedViews = StripeSdkPackage().createViewManagers(context).map { it.name }
    assertThat(unextractedViews).containsAtLeast(
      "AddToWalletButton",
      "NavigationBar",
      "StripeConnectInlineHost",
    )
    assertThat(unextractedViews).containsNoneIn(paymentViews)
  }

  @Test
  fun thePaymentsPackagePublishesStripePayments() {
    val paymentsPackage = StripePaymentsPackage()
    assertThat(paymentsPackage.getModule("StripePayments", context))
      .isInstanceOf(StripePaymentsModule::class.java)
    assertThat(paymentsPackage.getReactModuleInfoProvider().getReactModuleInfos().keys)
      .containsExactly("StripePayments")
  }

  @Test
  fun isAvailableResolvesTrue() {
    val promise = mock(Promise::class.java)
    StripePaymentsModule(context).isAvailable(promise)
    verify(promise).resolve(true)
    verifyNoMoreInteractions(promise)
  }
}
