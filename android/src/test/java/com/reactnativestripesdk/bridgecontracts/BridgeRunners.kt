package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactApplicationContext
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EmbeddedPaymentElementViewManager
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.OnrampSdkModule
import com.reactnativestripesdk.PaymentMethodCreateParamsException
import com.reactnativestripesdk.PaymentMethodCreateParamsFactory
import com.reactnativestripesdk.PaymentSheetManager
import com.reactnativestripesdk.StripeSdkModule
import com.reactnativestripesdk.buildIntentConfiguration
import com.reactnativestripesdk.buildPaymentSheetConfiguration
import com.reactnativestripesdk.mapToRowSelectionBehaviorType
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.StripeError
import com.stripe.android.core.exception.APIException
import com.stripe.android.core.exception.AuthenticationException
import com.stripe.android.core.exception.InvalidRequestException
import com.stripe.android.core.exception.PermissionException
import com.stripe.android.exception.CardException
import com.stripe.android.model.ConfirmStripeIntentParams
import com.stripe.android.model.RadarSession
import org.json.JSONObject
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

/**
 * One runner per bridge method. Each calls the production mapper with the
 * fixture input and returns the objects the assertion keys resolve against.
 */
internal object BridgeRunners {
  val forMethod: Map<String, (BridgeFixture) -> BridgeObservation> by lazy {
    coreAndConfirmRunners +
      paymentSheetAndEmbeddedRunners +
      CustomerSheetAndPlatformPayRunners.runners +
      CheckoutAndVerticalRunners.runners +
      ComponentRunners.runners
  }

  const val PUBLISHABLE_KEY = "pk_test_bridge_contracts"

  fun initialiseParams() =
    JavaOnlyMap.of("publishableKey", PUBLISHABLE_KEY, "appInfo", JavaOnlyMap.of("name", "bridge-contracts"))

  /** What the promise settled with: the resolved value, the rejection, or "<unresolved>". */
  fun settledValue(promise: FakePromise): Any? {
    promise.resolveCalls.asChannel().tryReceive().getOrNull()?.let { return it.value }
    promise.rejectCalls.asChannel().tryReceive().getOrNull()?.let { rejection ->
      return mapOf("rejected" to mapOf("code" to rejection.code, "message" to rejection.message))
    }
    return "<unresolved>"
  }

  private val coreAndConfirmRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initialise" to ::initialise,
      "StripeSdk.createRadarSession" to ::createRadarSession,
      "OnrampSdk.initialise" to ::onrampInitialise,
      "StripeSdk.createPaymentMethod" to ::createPaymentMethod,
      "StripeSdk.confirmPayment" to ::confirmPayment,
      "StripeSdk.confirmSetupIntent" to ::confirmSetupIntent,
      "StripeSdk.createToken" to { fixture ->
        moduleResult { module, promise -> module.createToken(requireNotNull(fixture.map("params")), promise) }
      },
      "StripeSdk.verifyMicrodeposits" to { fixture ->
        moduleResult { module, promise ->
          module.verifyMicrodeposits(
            fixture.boolean("isPaymentIntent"),
            requireNotNull(fixture.string("clientSecret")),
            requireNotNull(fixture.map("params")),
            promise,
          )
        }
      },
      "StripeSdk.collectBankAccount" to { fixture ->
        moduleResult { module, promise ->
          module.collectBankAccount(
            fixture.boolean("isPaymentIntent"),
            requireNotNull(fixture.string("clientSecret")),
            requireNotNull(fixture.map("params")),
            promise,
          )
        }
      },
    )

  private val paymentSheetAndEmbeddedRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initPaymentSheet" to ::initPaymentSheet,
      "StripeSdk.presentPaymentSheet" to { fixture ->
        moduleResult { module, promise ->
          module.presentPaymentSheet(requireNotNull(fixture.map("options")), promise)
        }
      },
      "StripeSdk.intentCreationCallback" to { fixture ->
        moduleResult { module, promise ->
          module.intentCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripeSdk.confirmationTokenCreationCallback" to { fixture ->
        moduleResult { module, promise ->
          module.confirmationTokenCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripeSdk.customPaymentMethodResultCallback" to { fixture ->
        moduleResult { module, promise -> module.customPaymentMethodResultCallback(fixture.map("result"), promise) }
      },
      "StripeSdk.createEmbeddedPaymentElement" to ::createEmbeddedPaymentElement,
      "StripeSdk.updateEmbeddedPaymentElement" to ::updateEmbeddedPaymentElement,
    )

  private val intentConfigurationAliases =
    mapOf("intentConfiguration.mode.setupFutureUsage" to "intentConfiguration.mode.setupFutureUse")

  internal fun FakePromise.resolvedValue(): Any? = resolveCalls.takeItem().value

  private fun initPaymentSheet(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val promise = FakePromise()
    PaymentConfiguration.init(context, "pk_test_bridge_contracts")
    context.onHostResume(host.get())
    val manager = PaymentSheetManager(context, params, promise)
    try {
      manager.create()
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(
        roots =
          mapOf(
            "result" to promise.resolvedValue(),
            "sheet" to manager,
            "configuration" to runCatching { buildPaymentSheetConfiguration(params, context) }.getOrNull(),
            "intentConfiguration" to
              runCatching { buildIntentConfiguration(params.getMap("intentConfiguration")) }.getOrNull(),
          ),
        aliases =
          intentConfigurationAliases +
            ("configuration.shippingDetails.phone" to "configuration.shippingDetails.phoneNumber"),
      )
    } finally {
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  /** The view manager's prop setters call these parsers without catching, so a throw reaches React. */
  private fun createEmbeddedPaymentElement(fixture: BridgeFixture): BridgeObservation {
    val manager = EmbeddedPaymentElementViewManager()
    val configuration = requireNotNull(fixture.map("configuration"))
    val element = runCatching { manager.parseElementConfiguration(configuration, RuntimeEnvironment.getApplication()) }
    val intent = runCatching { manager.parseIntentConfiguration(requireNotNull(fixture.map("intentConfig"))) }
    val thrown = (intent.exceptionOrNull() ?: element.exceptionOrNull())?.let { error ->
      error.javaClass.simpleName + (error.message?.let { ": $it" } ?: "")
    }
    return BridgeObservation(
      roots =
        mapOf(
          "configuration" to element.getOrNull(),
          "rowSelectionBehavior" to mapToRowSelectionBehaviorType(configuration),
          "intentConfiguration" to intent.getOrNull(),
          "thrown" to thrown,
        ),
      aliases = intentConfigurationAliases + ("configuration.rowSelectionBehavior" to "rowSelectionBehavior"),
    )
  }

  private fun updateEmbeddedPaymentElement(fixture: BridgeFixture): BridgeObservation {
    val manager = EmbeddedPaymentElementViewManager()
    val intentConfiguration = manager.jsonToWritableMap(JSONObject(fixture.jsonString("intentConfig")))
    val update =
      moduleResult { module, promise ->
        module.updateEmbeddedPaymentElement(requireNotNull(fixture.map("intentConfig")), promise)
      }
    return BridgeObservation(
      roots = update.roots + ("intentConfiguration" to buildIntentConfiguration(intentConfiguration)),
      aliases = intentConfigurationAliases,
    )
  }

  /** Calls a StripeSdkModule method that settles before any network call. */
  fun moduleResult(call: (StripeSdkModule, FakePromise) -> Unit): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      call(module, promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      module.invalidate()
    }
  }

  /**
   * Same as [moduleResult], and also hands the callback the context used to construct the payments
   * module so callers can initialise the core module without reading a protected context.
   */
  fun moduleResult(
    call: (StripeSdkModule, FakePromise, ReactApplicationContext) -> Unit,
  ): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      call(module, promise, context)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      module.invalidate()
    }
  }

  private fun createPaymentMethod(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val options = requireNotNull(fixture.map("options"))
    val factory = PaymentMethodCreateParamsFactory(params.getMap("paymentMethodData"), options, null, null)
    val type = requireNotNull(mapToPaymentMethodType(params.getString("paymentMethodType")))
    return try {
      BridgeObservation(roots = mapOf("api" to factory.createPaymentMethodParams(type).toParamMap()))
    } catch (_: PaymentMethodCreateParamsException) {
      moduleResult { module, promise -> module.createPaymentMethod(params, options, promise) }
    }
  }

  private fun confirmPayment(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmPaymentParams") { module, promise ->
      module.confirmPayment(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        fixture.map("params"),
        fixture.map("options"),
        promise,
      )
    }

  private fun confirmSetupIntent(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmSetupParams") { module, promise ->
      module.confirmSetupIntent(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        requireNotNull(fixture.map("params")),
        requireNotNull(fixture.map("options")),
        promise,
      )
    }

  /**
   * Confirms through a module initialised with a urlScheme Android may use for return URLs. The
   * api root is the confirm params the module hands its PaymentLauncherManager, which settles the
   * promise with the missing-activity error before PaymentLauncher would send them.
   */
  private fun confirmedParams(
    field: String,
    call: (StripeSdkModule, FakePromise) -> Unit,
  ): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      com.reactnativestripe.core.StripeSdkModule(context).initialise(
        JavaOnlyMap.of(
          "publishableKey",
          PUBLISHABLE_KEY,
          "appInfo",
          JavaOnlyMap.of("name", "bridge-contracts"),
          "urlScheme",
          "bridgecontracts",
          "setReturnUrlSchemeOnAndroid",
          true,
        ),
        FakePromise(),
      )
      call(module, promise)
      shadowOf(Looper.getMainLooper()).idle()
      val launcher = BridgeAssert.child(module, "paymentLauncherManager")
      val params = BridgeAssert.child(launcher, field) as? ConfirmStripeIntentParams
      return BridgeObservation(roots = mapOf("api" to params?.toParamMap(), "result" to settledValue(promise)))
    } finally {
      module.invalidate()
      Stripe.appInfo = null
    }
  }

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
    val params = requireNotNull(fixture.map("params"))
    val fraudSignalsBefore = Stripe.advancedFraudSignalsEnabled
    if (params.hasKey("advancedFraudSignalsEnabled")) {
      Stripe.advancedFraudSignalsEnabled = !params.getBoolean("advancedFraudSignalsEnabled")
    } else {
      Stripe.advancedFraudSignalsEnabled = true
    }
    try {
      com.reactnativestripe.core.StripeSdkModule(context).initialise(params, promise)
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
            "fraudSignals" to mapOf("enabled" to Stripe.advancedFraudSignalsEnabled),
            "sdk" to module,
            "threeDS" to BridgeAssert.child(PaymentAuthConfig.get(), "stripe3ds2Config"),
          ),
        aliases = threeDSAliases,
      )
    } finally {
      Stripe.advancedFraudSignalsEnabled = fraudSignalsBefore
      ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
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

  private fun createRadarSession(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved =
      ClientSnapshot(
        StripeClientHolder.stripe,
        StripeClientHolder.publishableKey,
        StripeClientHolder.stripeAccountId,
        StripeClientHolder.urlScheme,
      )
    val callsApi = radarCallsApi(fixture.name)
    val host =
      if (fixture.name.endsWith("success.json") || callsApi) {
        Robolectric.buildActivity(AppCompatActivity::class.java).apply {
          get().setTheme(androidx.appcompat.R.style.Theme_AppCompat)
          setup()
        }
      } else {
        null
      }
    try {
      when {
        fixture.name.endsWith("without-init.json") -> StripeClientHolder.stripe = null
        fixture.name.endsWith("without-activity.json") -> StripeClientHolder.stripe = mock(Stripe::class.java)
        fixture.name.endsWith("success.json") -> {
          StripeClientHolder.stripeAccountId = "acct_bridge"
          StripeClientHolder.stripe = radarStripe { callback ->
            callback.onSuccess(RadarSession("rse_bridge_contracts"))
          }
          context.onHostResume(requireNotNull(host).get())
        }
        callsApi -> {
          StripeClientHolder.stripeAccountId = "acct_bridge"
          val failure = radarFailure(fixture.name)
          StripeClientHolder.stripe = radarStripe { callback -> callback.onError(failure) }
          context.onHostResume(requireNotNull(host).get())
        }
        else -> error("unsupported createRadarSession fixture ${fixture.name}")
      }
      module.createRadarSession(promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      host?.pause()?.stop()?.destroy()
      StripeClientHolder.stripe = saved.stripe
      StripeClientHolder.publishableKey = saved.publishableKey
      StripeClientHolder.stripeAccountId = saved.stripeAccountId
      StripeClientHolder.urlScheme = saved.urlScheme
    }
  }

  private fun radarCallsApi(name: String): Boolean =
    name.endsWith("stripe-error.json") ||
      name.endsWith("card-error.json") ||
      name.endsWith("invalid-request-error.json") ||
      name.endsWith("authentication-error.json") ||
      name.endsWith("stripe-exception.json") ||
      name.endsWith("other-error.json")

  private fun radarFailure(name: String): Exception {
    fun declined(message: String) =
      StripeError(
        "card_error",
        message,
        "card_declined",
        null,
        "insufficient_funds",
        null,
        null,
        null,
      )
    return when {
      name.endsWith("stripe-error.json") ->
        APIException(
          StripeError(
            "invalid_request_error",
            "Radar is unavailable",
            "radar_session_failed",
            null,
            null,
            null,
            null,
            null,
          ),
          "req_bridge",
          400,
          "Radar is unavailable",
          null,
        )
      name.endsWith("card-error.json") ->
        CardException(declined("Card was declined for radar"), "req_bridge")
      name.endsWith("invalid-request-error.json") ->
        InvalidRequestException(
          declined("Invalid radar request"),
          "req_bridge",
          400,
          "Invalid radar request",
          null,
        )
      name.endsWith("authentication-error.json") ->
        AuthenticationException(declined("Radar authentication failed"), "req_bridge")
      name.endsWith("stripe-exception.json") ->
        PermissionException(declined("Radar permission denied"), "req_bridge")
      name.endsWith("other-error.json") -> IllegalStateException("Radar failed unexpectedly")
      else -> error("unsupported createRadarSession fixture $name")
    }
  }

  private fun radarStripe(
    deliver: (ApiResultCallback<RadarSession>) -> Unit,
  ): Stripe {
    val stripe = mock(Stripe::class.java)
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      deliver(callback)
      null
    }.`when`(stripe).createRadarSession(
      nullableAny(String::class.java),
      nullableAny<ApiResultCallback<RadarSession>>(ApiResultCallback::class.java),
      nullableAny(AppCompatActivity::class.java),
    )
    return stripe
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> nullableAny(type: Class<*>): T =
    org.mockito.Mockito.any(type) as T

  private data class ClientSnapshot(
    val stripe: Stripe?,
    val publishableKey: String?,
    val stripeAccountId: String?,
    val urlScheme: String?,
  )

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
