package com.reactnativestripesdk.bridgecontracts

import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.OnrampSdkModule
import com.reactnativestripesdk.StripeSdkModule
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.robolectric.RuntimeEnvironment

/**
 * One runner per bridge method. Each calls the production mapper with the
 * fixture input and returns the objects the assertion keys resolve against.
 */
internal object BridgeRunners {
  val forMethod: Map<String, (BridgeFixture) -> BridgeObservation> by lazy {
    coreRunners
  }

  private val coreRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initialise" to ::initialise,
      "OnrampSdk.initialise" to ::onrampInitialise,
    )

  internal fun FakePromise.resolvedValue(): Any? = resolveCalls.takeItem().value

  private val threeDSAliases =
    mapOf(
      "threeDS.label" to "threeDS.uiCustomization.uiCustomization.labelCustomization",
      "threeDS.label.headingFontSize" to
        "threeDS.uiCustomization.uiCustomization.labelCustomization.headingTextFontSize",
      "threeDS.navigationBar" to "threeDS.uiCustomization.uiCustomization.toolbarCustomization",
      "threeDS.textField" to "threeDS.uiCustomization.uiCustomization.textBoxCustomization",
      "threeDS.textField.borderRadius" to "threeDS.uiCustomization.uiCustomization.textBoxCustomization.cornerRadius",
      "threeDS.accentColor" to "threeDS.uiCustomization.uiCustomization.accentColor",
    )

  private fun initialise(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      module.initialise(requireNotNull(fixture.map("params")), promise)
      val paymentConfiguration = PaymentConfiguration.getInstance(context)
      return BridgeObservation(
        roots =
          mapOf(
            "result" to promise.resolvedValue(),
            "apiClient" to
              mapOf(
                "publishableKey" to paymentConfiguration.publishableKey,
                "stripeAccount" to paymentConfiguration.stripeAccountId,
                "appInfo" to Stripe.appInfo,
              ),
            "sdk" to module,
            "threeDS" to BridgeAssert.child(PaymentAuthConfig.get(), "stripe3ds2Config"),
          ),
        aliases = threeDSAliases,
      )
    } finally {
      module.invalidate()
      Stripe.appInfo = null
      PaymentAuthConfig.init(
        PaymentAuthConfig
          .Builder()
          .set3ds2Config(PaymentAuthConfig.Stripe3ds2Config.Builder().build())
          .build(),
      )
    }
  }

  private fun onrampInitialise(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = OnrampSdkModule(context)
    val promise = FakePromise()
    try {
      module.initialise(requireNotNull(fixture.map("params")), promise)
      return BridgeObservation(roots = mapOf("result" to promise.resolvedValue(), "onramp" to module))
    } finally {
      module.invalidate()
    }
  }
}
