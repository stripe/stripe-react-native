package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EmbeddedPaymentElementView
import com.reactnativestripesdk.EmbeddedPaymentElementViewManager
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.OnrampSdkModule
import com.reactnativestripesdk.PaymentMethodCreateParamsException
import com.reactnativestripesdk.PaymentMethodCreateParamsFactory
import com.reactnativestripesdk.PaymentSheetManager
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.StripeSdkModule
import com.reactnativestripesdk.buildIntentConfiguration
import com.reactnativestripesdk.buildPaymentSheetConfiguration
import com.reactnativestripesdk.mapToRowSelectionBehaviorType
import com.reactnativestripesdk.restorePaymentConfiguration
import com.reactnativestripesdk.savedPaymentConfiguration
import com.reactnativestripesdk.setHolderFields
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
import org.mockito.Mockito.mockConstruction
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

/**
 * One runner per bridge method. Each calls the production mapper with the
 * fixture input and returns the objects the assertion keys resolve against.
 */
// Already over LargeClass before Wave B; keep runners co-located until a dedicated split.
@Suppress("LargeClass")
internal object BridgeRunners {
  val forMethod: Map<String, (BridgeFixture) -> BridgeObservation> by lazy {
    coreAndConfirmRunners +
      paymentSheetAndEmbeddedRunners +
      CustomerSheetAndPlatformPayRunners.runners +
      CheckoutAndVerticalRunners.runners +
      ComponentRunners.runners +
      PaymentIntentRunners.runners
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

  private val coreAndConfirmRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initialise" to ::initialise,
      "StripeSdk.configure" to ::configure,
      "StripeSdk.getConstants" to { getConstants() },
      "StripeSdk.createRadarSession" to ::createRadarSession,
      "OnrampSdk.initialise" to ::onrampInitialise,
      "StripePayments.createPaymentMethod" to ::createPaymentMethod,
      "StripePayments.confirmPayment" to ::confirmPayment,
      "StripePayments.confirmSetupIntent" to ::confirmSetupIntent,
      "StripePayments.createToken" to { fixture ->
        moduleResult { module, promise ->
          module.createToken(requireNotNull(fixture.map("params")), fixture.map("client"), promise)
        }
      },
      "StripeSdk.verifyMicrodeposits" to { fixture ->
        unextractedResult { module, promise ->
          module.verifyMicrodeposits(
            fixture.boolean("isPaymentIntent"),
            requireNotNull(fixture.string("clientSecret")),
            requireNotNull(fixture.map("params")),
            fixture.map("client"),
            promise,
          )
        }
      },
      "StripeSdk.collectBankAccount" to { fixture ->
        unextractedResult { module, promise ->
          module.collectBankAccount(
            fixture.boolean("isPaymentIntent"),
            requireNotNull(fixture.string("clientSecret")),
            requireNotNull(fixture.map("params")),
            fixture.map("client"),
            promise,
          )
        }
      },
    )

  private val paymentSheetAndEmbeddedRunners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripePayments.initPaymentSheet" to ::initPaymentSheet,
      "StripePayments.presentPaymentSheet" to { fixture ->
        moduleResult { module, promise ->
          module.presentPaymentSheet(requireNotNull(fixture.map("options")), promise)
        }
      },
      "StripePayments.confirmPaymentSheetPayment" to { fixture ->
        moduleResult { module, promise ->
          module.confirmPaymentSheetPayment(requireNotNull(fixture.map("options")), promise)
        }
      },
      "StripePayments.intentCreationCallback" to { fixture ->
        moduleResult { module, promise ->
          module.intentCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripePayments.platformPayIntentCreationCallback" to { fixture ->
        moduleResult { module, promise ->
          module.platformPayIntentCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripePayments.confirmationTokenCreationCallback" to { fixture ->
        moduleResult { module, promise ->
          module.confirmationTokenCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripePayments.customPaymentMethodResultCallback" to { fixture ->
        moduleResult { module, promise -> module.customPaymentMethodResultCallback(fixture.map("result"), promise) }
      },
      "StripePayments.createEmbeddedPaymentElement" to ::createEmbeddedPaymentElement,
      "StripePayments.updateEmbeddedPaymentElement" to ::updateEmbeddedPaymentElement,
      "StripePayments.confirmEmbeddedPaymentElement" to { fixture ->
        moduleResult { module, promise ->
          module.confirmEmbeddedPaymentElement(
            fixture.double("viewTag"),
            fixture.string("confirmSurfaceId"),
            promise,
          )
        }
      },
    )

  private val intentConfigurationAliases =
    mapOf("intentConfiguration.mode.setupFutureUsage" to "intentConfiguration.mode.setupFutureUse")

  internal fun FakePromise.resolvedValue(): Any? = resolveCalls.takeItem().value

  private fun initPaymentSheet(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val promise = FakePromise()
    val savedKey = StripeClientHolder.publishableKey
    setHolderFields(publishableKey = PUBLISHABLE_KEY)
    PaymentConfiguration.init(context, "pk_test_bridge_contracts")
    context.onHostResume(host.get())
    val callClient = ProcessClientGuard.passedClientOrNull(fixture.map("client"))
    val manager = PaymentSheetManager(context, params, promise, callClient)
    try {
      manager.create()
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(
        roots =
          mapOf(
            "result" to promise.resolvedValue(),
            "sheet" to manager,
            "configuration" to
              runCatching { buildPaymentSheetConfiguration(params, context, callClient) }.getOrNull(),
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
      setHolderFields(publishableKey = savedKey)
    }
  }

  /**
   * The view manager's prop setters call these parsers without catching, so a throw reaches React.
   * createEmbeddedPaymentElement does not keep a client for a later view. This module fixture has
   * no view `client` prop, so the parse uses a view with no client.
   */
  private fun createEmbeddedPaymentElement(fixture: BridgeFixture): BridgeObservation {
    val manager = EmbeddedPaymentElementViewManager()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val configuration = requireNotNull(fixture.map("configuration"))
    val savedKey = StripeClientHolder.publishableKey
    setHolderFields(publishableKey = PUBLISHABLE_KEY)
    val element =
      try {
        module.createEmbeddedPaymentElement(
          requireNotNull(fixture.map("intentConfig")),
          configuration,
          fixture.map("client"),
          FakePromise(),
        )
        val view = EmbeddedPaymentElementView(context)
        runCatching { manager.parseElementConfiguration(configuration, view) }
      } finally {
        setHolderFields(publishableKey = savedKey)
        module.invalidate()
      }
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

  /** Calls a StripeSdkModule method that stays on the unextracted tree. */
  fun unextractedResult(call: (StripeSdkModule, FakePromise) -> Unit): BridgeObservation {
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

  /** Calls a StripePaymentsModule method that settles before any network call. */
  fun moduleResult(call: (StripePaymentsModule, FakePromise) -> Unit): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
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
    call: (StripePaymentsModule, FakePromise, ReactApplicationContext) -> Unit,
  ): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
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
      moduleResult { module, promise -> module.createPaymentMethod(params, options, fixture.map("client"), promise) }
    }
  }

  private fun confirmPayment(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmPaymentParams") { module, promise ->
      module.confirmPayment(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        fixture.map("params"),
        fixture.map("options"),
        fixture.map("client"),
        promise,
      )
    }

  private fun confirmSetupIntent(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmSetupParams") { module, promise ->
      module.confirmSetupIntent(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        requireNotNull(fixture.map("params")),
        requireNotNull(fixture.map("options")),
        fixture.map("client"),
        promise,
      )
    }

  /**
   * Confirms through an initialised module. The api root is the confirm params the module hands
   * its PaymentLauncherManager, which settles the promise with the missing-activity error before
   * PaymentLauncher would send them. Return URLs come from options.returnURL when present.
   */
  private fun confirmedParams(
    field: String,
    call: (StripePaymentsModule, FakePromise) -> Unit,
  ): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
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

  /** Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout, which initialise must keep. */
  private fun initialise(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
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
    fixture.map("client")?.let { return createRadarSessionForClient(fixture, it) }
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved =
      ClientSnapshot(
        StripeClientHolder.stripe,
        StripeClientHolder.publishableKey,
        StripeClientHolder.stripeAccountId,
      )
    val savedCleared = StripeClientHolder.cleared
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
            stripeAccountId = "acct_bridge",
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
      module.createRadarSession(null, promise)
      shadowOf(Looper.getMainLooper()).idle()
      return BridgeObservation(roots = mapOf("result" to settledValue(promise)))
    } finally {
      host?.pause()?.stop()?.destroy()
      setHolderFields(saved.stripe, saved.publishableKey, saved.stripeAccountId)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    }
  }

  private fun createRadarSessionForClient(fixture: BridgeFixture, client: ReadableMap): BridgeObservation =
    if (fixture.name.endsWith("without-init.json")) {
      createRadarSessionWithClientWithoutInit(client)
    } else {
      createRadarSessionWithClient(client, recordClient = !fixture.name.endsWith("invalid-key.json"))
    }

  /**
   * Installs a process client, records the `Stripe` instance the module creates the session
   * on (any instance it constructs is a mock), and reports the installed client after the call.
   * Without [recordClient] the module constructs a real `Stripe`, so its key validation runs.
   */
  private fun createRadarSessionWithClient(client: ReadableMap, recordClient: Boolean): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved =
      ClientSnapshot(
        StripeClientHolder.stripe,
        StripeClientHolder.publishableKey,
        StripeClientHolder.stripeAccountId,
      )
    val savedGeneration = StripeClientHolder.generation
    val savedCleared = StripeClientHolder.cleared
    val savedConfiguration = savedPaymentConfiguration(context)
    val host =
      Robolectric.buildActivity(AppCompatActivity::class.java).apply {
        get().setTheme(androidx.appcompat.R.style.Theme_AppCompat)
        setup()
      }
    try {
      StripeClientHolder.install(context, mock(Stripe::class.java), "pk_test_bridge_process", "acct_bridge_process")
      context.onHostResume(host.get())
      val radarClient = if (recordClient) recordRadarClient { module.createRadarSession(client, promise) } else null
      if (!recordClient) module.createRadarSession(client, promise)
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
      restorePaymentConfiguration(context, savedConfiguration)
      module.invalidate()
    }
  }

  /** Calls with [client] while no process client is installed and reports whether a `Stripe` was built. */
  private fun createRadarSessionWithClientWithoutInit(client: ReadableMap): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = com.reactnativestripe.core.StripeSdkModule(context)
    val promise = FakePromise()
    val saved =
      ClientSnapshot(
        StripeClientHolder.stripe,
        StripeClientHolder.publishableKey,
        StripeClientHolder.stripeAccountId,
      )
    val savedCleared = StripeClientHolder.cleared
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

  /** Runs [call] with a mock holder `Stripe` and reports the key and account the session used. */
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
    return mapOf(
      "publishableKey" to (constructedKeys.singleOrNull() ?: StripeClientHolder.publishableKey),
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

private fun FakePromise.RejectCall.observed(): Map<String, String?> =
  buildMap {
    put("code", code)
    put("message", message)
    userInfo?.takeIf { it.hasKey("stripeErrorCode") }?.let { put("stripeErrorCode", it.getString("stripeErrorCode")) }
  }
