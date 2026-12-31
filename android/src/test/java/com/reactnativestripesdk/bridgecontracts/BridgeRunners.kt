package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.OnrampSdkModule
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.StripeSdkModule
import com.reactnativestripesdk.setHolderFields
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
import com.stripe.android.model.RadarSession
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

/**
 * One runner per bridge method. Each calls the production mapper with the
 * fixture input and returns the objects the assertion keys resolve against.
 * Radar call-client fixtures pass the fixture client. Other runners still omit it.
 */
internal object BridgeRunners {
  val forMethod: Map<String, (BridgeFixture) -> BridgeObservation> by lazy {
    coreRunners +
      PaymentRunners.runners +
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
      return mapOf("rejected" to rejection.observed())
    }
    return "<unresolved>"
  }

  private val coreRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initialise" to ::rootInitialise,
      "StripeCoreSdk.initialise" to ::initialise,
      "StripeCoreSdk.configure" to ::configure,
      "StripeCoreSdk.getConstants" to { getConstants() },
      "StripeCoreSdk.createRadarSession" to ::createRadarSession,
      "OnrampSdk.initialise" to ::onrampInitialise,
    )

  internal fun FakePromise.resolvedValue(): Any? = resolveCalls.takeItem().value

  /** Calls a StripeSdkModule method that settles before any network call. */
  fun moduleResult(call: (StripeSdkModule, FakePromise) -> Unit): BridgeObservation =
    moduleResult { module, promise, _ -> call(module, promise) }

  /**
   * Same as [moduleResult], and also hands the callback the context used to construct the payments
   * module so callers can initialise the core module without reading a protected context.
   */
  fun moduleResult(
    call: (StripeSdkModule, FakePromise, ReactApplicationContext) -> Unit,
  ): BridgeObservation {
    // A call can emit before it settles (createCheckout publishes its first session). The
    // contract reads the promise, so events go to an emitter that drops them.
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(jsInterface.cast(DeviceEventManagerModule.RCTDeviceEventEmitter { _, _ -> }))

        override fun <T : com.facebook.react.bridge.NativeModule> getNativeModule(
          nativeModuleInterface: Class<T>,
        ): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    val promise = FakePromise()
    try {
      call(module, promise, context)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
    }
  }

  /** Calls a StripePaymentsModule method that settles before any network call. */
  fun paymentsModuleResult(call: (StripePaymentsModule, FakePromise) -> Unit): BridgeObservation {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(jsInterface.cast(DeviceEventManagerModule.RCTDeviceEventEmitter { _, _ -> }))

        override fun <T : com.facebook.react.bridge.NativeModule> getNativeModule(
          nativeModuleInterface: Class<T>,
        ): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    val promise = FakePromise()
    try {
      call(paymentsModule, promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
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

  private fun getConstants(): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    try {
      @Suppress("UNCHECKED_CAST")
      val constants = module.constants as Map<String, Any?>
      return BridgeObservation(roots = mapOf("constants" to shapeConstants(constants)))
    } finally {
      module.invalidate()
    }
  }

  private fun shapeConstants(raw: Map<String, Any?>): Map<String, Any?> {
    @Suppress("UNCHECKED_CAST")
    val api = raw["API_VERSIONS"] as? Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    val system = raw["SYSTEM_INFO"] as? Map<String, Any?>
    fun present(value: Any?): Boolean = value is String || value is Boolean
    return mapOf(
      "API_VERSIONS" to
        mapOf(
          "CORE" to present(api?.get("CORE")),
          "ISSUING" to present(api?.get("ISSUING")),
        ),
      "SYSTEM_INFO" to
        mapOf(
          "sdkVersion" to present(system?.get("sdkVersion")),
          "osVersion" to present(system?.get("osVersion")),
          "deviceType" to present(system?.get("deviceType")),
          "appName" to present(system?.get("appName")),
          "appVersion" to present(system?.get("appVersion")),
          "isNewArchitecture" to present(system?.get("isNewArchitecture")),
          "reactNativeVersion" to present(system?.get("reactNativeVersion")),
        ),
    )
  }

  /** Root initialise applies 3DS. Android no longer stores urlScheme. */
  private fun rootInitialise(fixture: BridgeFixture): BridgeObservation {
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
            "sdk" to mapOf("urlScheme" to null),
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

  /** Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout, which initialise must keep. */
  private fun initialise(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    val params = requireNotNull(fixture.map("params"))
    val fraudSignalsBefore = Stripe.advancedFraudSignalsEnabled
    Stripe.advancedFraudSignalsEnabled =
      !params.hasKey("advancedFraudSignalsEnabled") || !params.getBoolean("advancedFraudSignalsEnabled")
    initThreeDSTimeout(9)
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
      StripeClientHolder.clear()
      module.invalidate()
      Stripe.appInfo = null
      initThreeDSTimeout(null)
    }
  }

  private fun initThreeDSTimeout(timeout: Int?) {
    val config = PaymentAuthConfig.Stripe3ds2Config.Builder()
    timeout?.let { config.setTimeout(it) }
    PaymentAuthConfig.init(PaymentAuthConfig.Builder().set3ds2Config(config.build()).build())
  }

  /** Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout so each write is visible. */
  private fun configure(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val params = requireNotNull(fixture.map("params"))
    val fraudSignalsBefore = Stripe.advancedFraudSignalsEnabled
    Stripe.advancedFraudSignalsEnabled =
      !params.hasKey("advancedFraudSignalsEnabled") || !params.getBoolean("advancedFraudSignalsEnabled")
    initThreeDSTimeout(9)
    try {
      module.configure(params, promise)
      return BridgeObservation(
        roots =
          mapOf(
            "result" to promise.resolvedValue(),
            "fraudSignals" to mapOf("enabled" to Stripe.advancedFraudSignalsEnabled),
            "threeDS" to BridgeAssert.child(PaymentAuthConfig.get(), "stripe3ds2Config"),
          ),
        aliases = threeDSAliases,
      )
    } finally {
      Stripe.advancedFraudSignalsEnabled = fraudSignalsBefore
      module.invalidate()
      initThreeDSTimeout(null)
    }
  }

  private fun createRadarSession(fixture: BridgeFixture): BridgeObservation {
    fixture.map("client")?.let { client ->
      if (fixture.name.contains("call-client")) {
        return createRadarSessionForClient(fixture, client)
      }
    }
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved = StripeClientHolder.installed()
    val savedCleared = StripeClientHolder.snapshot().cleared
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
        fixture.name.endsWith("without-init.json") -> {
          setHolderFields(stripe = null)
          ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
        }
        fixture.name.endsWith("without-activity.json") -> setHolderFields(stripe = mock(Stripe::class.java))
        fixture.name.endsWith("success.json") -> {
          setHolderFields(
            stripe =
              radarStripe { callback ->
                callback.onSuccess(RadarSession("rse_bridge_contracts"))
              },
            publishableKey = "pk_test_bridge_process",
            stripeAccountId = "acct_bridge_process",
          )
          context.onHostResume(requireNotNull(host).get())
        }
        callsApi -> {
          val failure = radarFailure(fixture.name)
          setHolderFields(
            stripe = radarStripe { callback -> callback.onError(failure) },
            stripeAccountId = "acct_bridge",
          )
          context.onHostResume(requireNotNull(host).get())
        }
        else -> error("unsupported createRadarSession fixture ${fixture.name}")
      }
      module.createRadarSession(fixture.map("client"), promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      host?.pause()?.stop()?.destroy()
      setHolderFields(saved.stripe, saved.publishableKey, saved.stripeAccountId)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    }
  }

  private fun createRadarSessionForClient(
    fixture: BridgeFixture,
    client: ReadableMap,
  ): BridgeObservation =
    if (fixture.name.endsWith("without-init.json")) {
      createRadarSessionWithClientWithoutInit(client)
    } else {
      createRadarSessionWithClient(client)
    }

  private fun createRadarSessionWithClient(client: ReadableMap): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved = StripeClientHolder.installed()
    val savedGeneration = StripeClientHolder.snapshot().generation
    val savedCleared = StripeClientHolder.snapshot().cleared
    val savedConfiguration = runCatching { PaymentConfiguration.getInstance(context) }.getOrNull()
    val host =
      Robolectric.buildActivity(AppCompatActivity::class.java).apply {
        get().setTheme(androidx.appcompat.R.style.Theme_AppCompat)
        setup()
      }
    try {
      StripeClientHolder.install(context, mock(Stripe::class.java), "pk_test_bridge_process", "acct_bridge_process")
      context.onHostResume(host.get())
      val radarClient = recordRadarClient { module.createRadarSession(client, promise) }
      val installed = PaymentConfiguration.getInstance(context)
      return BridgeObservation(
        roots =
          mapOf(
            "result" to settledValue(promise),
            "radarClient" to radarClient,
            "installed" to
              mapOf(
                "publishableKey" to installed.publishableKey,
                "stripeAccountId" to installed.stripeAccountId,
              ),
          ),
      )
    } finally {
      host.pause().stop().destroy()
      setHolderFields(saved.stripe, saved.publishableKey, saved.stripeAccountId)
      ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
      if (savedConfiguration == null) {
        PaymentConfiguration.clearInstance()
      } else {
        PaymentConfiguration.init(
          context,
          savedConfiguration.publishableKey,
          savedConfiguration.stripeAccountId,
        )
      }
      module.invalidate()
    }
  }

  private fun createRadarSessionWithClientWithoutInit(client: ReadableMap): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved = StripeClientHolder.installed()
    val savedCleared = StripeClientHolder.snapshot().cleared
    try {
      setHolderFields(stripe = null, publishableKey = null, stripeAccountId = null)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
      val created =
        mockConstruction(Stripe::class.java).use { construction ->
          module.createRadarSession(client, promise)
          shadowOf(Looper.getMainLooper()).idle()
          construction.constructed().isNotEmpty()
        }
      return BridgeObservation(
        roots = mapOf("result" to settledValue(promise), "callClientCreated" to created),
      )
    } finally {
      setHolderFields(saved.stripe, saved.publishableKey, saved.stripeAccountId)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
      module.invalidate()
    }
  }

  private fun recordRadarClient(call: () -> Unit): Map<String, Any?> {
    val requestedAccounts = mutableListOf<String?>()
    val constructedKeys = mutableListOf<String>()
    val deliver = { account: String?, callback: ApiResultCallback<RadarSession> ->
      requestedAccounts += account
      callback.onSuccess(RadarSession("rse_bridge_contracts"))
    }
    setHolderFields(stripe = stubRadar(mock(Stripe::class.java), deliver))
    mockConstruction(Stripe::class.java) { stripe, construction ->
      constructedKeys += construction.arguments().filterIsInstance<String>().first()
      stubRadar(stripe, deliver)
    }.use {
      call()
      shadowOf(Looper.getMainLooper()).idle()
    }
    val installed = StripeClientHolder.installed()
    return mapOf(
      "publishableKey" to (constructedKeys.singleOrNull() ?: installed.publishableKey),
      "stripeAccountId" to requestedAccounts.single(),
      "isProcessClient" to constructedKeys.isEmpty(),
    )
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
  ): Stripe = stubRadar(mock(Stripe::class.java)) { _, callback -> deliver(callback) }

  private fun stubRadar(
    stripe: Stripe,
    deliver: (String?, ApiResultCallback<RadarSession>) -> Unit,
  ): Stripe {
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      deliver(invocation.arguments[0] as String?, callback)
      null
    }.`when`(stripe).createRadarSession(
      // Core passes a null account. Mockito.any does not match null.
      org.mockito.ArgumentMatchers.nullable(String::class.java),
      nullableAny<ApiResultCallback<RadarSession>>(ApiResultCallback::class.java),
      nullableAny(AppCompatActivity::class.java),
    )
    return stripe
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> nullableAny(type: Class<*>): T =
    org.mockito.Mockito.any(type) as T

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

private fun FakePromise.RejectCall.observed(): Map<String, String?> =
  buildMap {
    put("code", code)
    put("message", message)
    userInfo?.takeIf { it.hasKey("stripeErrorCode") }?.let { put("stripeErrorCode", it.getString("stripeErrorCode")) }
  }
