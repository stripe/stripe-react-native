package com.reactnativestripesdk.bridgecontracts

import android.content.Context
import android.os.Looper
import android.view.ViewGroup
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EmbeddedPaymentElementViewManager
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.PaymentMethodCreateParamsException
import com.reactnativestripesdk.PaymentMethodCreateParamsFactory
import com.reactnativestripesdk.PaymentSheetManager
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.StripeSdkModule
import com.reactnativestripesdk.buildIntentConfiguration
import com.reactnativestripesdk.mapToRowSelectionBehaviorType
import com.reactnativestripesdk.setHolderFields
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.networking.StripeNetworkClient
import com.stripe.android.core.networking.StripeRequest
import com.stripe.android.core.networking.StripeResponse
import com.stripe.android.model.ConfirmStripeIntentParams
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers
import java.io.File

/** Confirm, Payment Sheet, and Embedded Payment Element runners. */
internal object PaymentRunners {
  private const val PROCESS_KEY = "pk_test_bridge_process"
  private const val PROCESS_ACCOUNT = "acct_bridge_process"

  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.createPaymentMethod" to ::createPaymentMethod,
      "StripeSdk.confirmPayment" to ::confirmPayment,
      "StripeSdk.confirmSetupIntent" to ::confirmSetupIntent,
      "StripeSdk.createToken" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.createToken(requireNotNull(fixture.map("params")), promise)
        }
      },
      "StripePayments.createPaymentMethod" to ::createPaymentsPaymentMethod,
      "StripePayments.confirmPayment" to ::confirmPaymentsPayment,
      "StripePayments.confirmSetupIntent" to ::confirmPaymentsSetupIntent,
      "StripePayments.createToken" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.createToken(requireNotNull(fixture.map("params")), promise)
        }
      },
      "StripePayments.retrievePaymentIntent" to ::retrievePaymentsPaymentIntent,
      "StripePayments.retrieveSetupIntent" to ::retrievePaymentsSetupIntent,
      "StripePayments.createTokenForCVCUpdate" to ::createPaymentsTokenForCVCUpdate,
      "StripePayments.handleNextAction" to ::handlePaymentsNextAction,
      "StripePayments.handleNextActionForSetup" to ::handlePaymentsNextActionForSetup,
      "StripeSdk.verifyMicrodeposits" to ::verifyMicrodeposits,
      "StripeSdk.collectBankAccount" to ::collectBankAccount,
      "StripeSdk.initPaymentSheet" to ::initPaymentSheet,
      "StripePayments.initPaymentSheet" to ::initPaymentsPaymentSheet,
      "StripeSdk.presentPaymentSheet" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.presentPaymentSheet(requireNotNull(fixture.map("options")), promise)
        }
      },
      "StripePayments.presentPaymentSheet" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.presentPaymentSheet(requireNotNull(fixture.map("options")), promise)
        }
      },
      "StripeSdk.intentCreationCallback" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.intentCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripePayments.intentCreationCallback" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.intentCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripeSdk.confirmationTokenCreationCallback" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.confirmationTokenCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripePayments.confirmationTokenCreationCallback" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.confirmationTokenCreationCallback(requireNotNull(fixture.map("result")), promise)
        }
      },
      "StripeSdk.customPaymentMethodResultCallback" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.customPaymentMethodResultCallback(fixture.map("result"), promise)
        }
      },
      "StripePayments.customPaymentMethodResultCallback" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.customPaymentMethodResultCallback(fixture.map("result"), promise)
        }
      },
      "StripeSdk.createEmbeddedPaymentElement" to ::createEmbeddedPaymentElement,
      "StripeSdk.updateEmbeddedPaymentElement" to ::updateEmbeddedPaymentElement,
      "StripePayments.createEmbeddedPaymentElement" to ::createEmbeddedPaymentElement,
      "StripePayments.updateEmbeddedPaymentElement" to ::updatePaymentsEmbeddedPaymentElement,
    )

  private val intentConfigurationAliases =
    mapOf("intentConfiguration.mode.setupFutureUsage" to "intentConfiguration.mode.setupFutureUse")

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
            "result" to with(BridgeRunners) { promise.resolvedValue() },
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

  private fun initPaymentsPaymentSheet(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val activity = host.get()
    val content = activity.findViewById<ViewGroup>(android.R.id.content)
    listOf(activity.window.decorView, content).forEach { root ->
      root.setViewTreeLifecycleOwner(activity)
      root.setViewTreeSavedStateRegistryOwner(activity)
      root.setViewTreeViewModelStoreOwner(activity)
    }
    val promise = FakePromise()
    val application = RuntimeEnvironment.getApplication()
    PaymentConfiguration.init(context, "pk_test_bridge_contracts")
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_bridge_contracts"),
      "pk_test_bridge_contracts",
      null,
    )
    context.onHostResume(activity)
    try {
      paymentsModule.initPaymentSheet(params, promise)
      shadowOf(Looper.getMainLooper()).idle()
      val manager = ReflectionHelpers.getField<PaymentSheetManager?>(paymentsModule, "paymentSheetManager")
      return BridgeObservation(
        roots =
          mapOf(
            "result" to with(BridgeRunners) { promise.resolvedValue() },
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
      paymentsModule.invalidate()
      module.invalidate()
      StripeClientHolder.clear()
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
      BridgeRunners.moduleResult { module, promise ->
        module.updateEmbeddedPaymentElement(requireNotNull(fixture.map("intentConfig")), promise)
      }
    return BridgeObservation(
      roots = update.roots + ("intentConfiguration" to buildIntentConfiguration(intentConfiguration)),
      aliases = intentConfigurationAliases,
    )
  }

  private fun updatePaymentsEmbeddedPaymentElement(fixture: BridgeFixture): BridgeObservation {
    val manager = EmbeddedPaymentElementViewManager()
    val intentConfiguration = manager.jsonToWritableMap(JSONObject(fixture.jsonString("intentConfig")))
    val update =
      BridgeRunners.paymentsModuleResult { module, promise ->
        module.updateEmbeddedPaymentElement(requireNotNull(fixture.map("intentConfig")), promise)
      }
    return BridgeObservation(
      roots = update.roots + ("intentConfiguration" to buildIntentConfiguration(intentConfiguration)),
      aliases = intentConfigurationAliases,
    )
  }

  private fun createPaymentMethod(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val options = requireNotNull(fixture.map("options"))
    val factory = PaymentMethodCreateParamsFactory(params.getMap("paymentMethodData"), options, null, null)
    val type = requireNotNull(mapToPaymentMethodType(params.getString("paymentMethodType")))
    return try {
      BridgeObservation(roots = mapOf("api" to factory.createPaymentMethodParams(type).toParamMap()))
    } catch (_: PaymentMethodCreateParamsException) {
      BridgeRunners.moduleResult { module, promise -> module.createPaymentMethod(params, options, promise) }
    }
  }

  private fun createPaymentsPaymentMethod(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val options = requireNotNull(fixture.map("options"))
    val factory = PaymentMethodCreateParamsFactory(params.getMap("paymentMethodData"), options, null, null)
    val type = requireNotNull(mapToPaymentMethodType(params.getString("paymentMethodType")))
    return try {
      BridgeObservation(roots = mapOf("api" to factory.createPaymentMethodParams(type).toParamMap()))
    } catch (_: PaymentMethodCreateParamsException) {
      BridgeRunners.paymentsModuleResult { module, promise ->
        module.createPaymentMethod(params, options, fixture.map("client"), promise)
      }
    }
  }

  private fun confirmPayment(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmPaymentParams") { module, _, promise ->
      module.confirmPayment(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        fixture.map("params"),
        fixture.map("options"),
        promise,
      )
    }

  private fun confirmPaymentsPayment(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmPaymentParams") { _, payments, promise ->
      payments.confirmPayment(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        fixture.map("params"),
        fixture.map("options"),
        fixture.map("client"),
        promise,
      )
    }

  private fun confirmSetupIntent(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmSetupParams") { module, _, promise ->
      module.confirmSetupIntent(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        requireNotNull(fixture.map("params")),
        requireNotNull(fixture.map("options")),
        promise,
      )
    }

  private fun confirmPaymentsSetupIntent(fixture: BridgeFixture): BridgeObservation =
    confirmedParams("confirmSetupParams") { _, payments, promise ->
      payments.confirmSetupIntent(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        requireNotNull(fixture.map("params")),
        requireNotNull(fixture.map("options")),
        fixture.map("client"),
        promise,
      )
    }

  /**
   * Confirms through a module initialised with a urlScheme. Android confirm reads
   * `options.returnURL` and sends none when that option is absent or empty. The api root is the confirm
   * params the module hands its PaymentLauncherManager, which settles the promise with the
   * missing-activity error before PaymentLauncher would send them.
   */
  private fun confirmedParams(
    field: String,
    call: (StripeSdkModule, StripePaymentsModule, FakePromise) -> Unit,
  ): BridgeObservation {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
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
      val params = BridgeRunners.initialiseParams()
      params.putString("urlScheme", "bridgecontracts")
      module.initialise(params, FakePromise())
      call(module, paymentsModule, promise)
      shadowOf(Looper.getMainLooper()).idle()
      val launcher = BridgeAssert.child(paymentsModule, "paymentLauncherManager")
      if (launcher == null) {
        return BridgeObservation(roots = mapOf("result" to BridgeRunners.settledValue(promise)))
      }
      val confirmed = BridgeAssert.child(launcher, field) as? ConfirmStripeIntentParams
      val api = (confirmed?.toParamMap() as? Map<String, Any?>)?.let { HashMap(it) }
      return BridgeObservation(
        roots = mapOf("api" to api, "result" to BridgeRunners.settledValue(promise)),
      )
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
      Stripe.appInfo = null
    }
  }

  /**
   * Amounts that are not length 2 fail before Stripe is touched. A two-value
   * amounts array reaches verify_microdeposits; the recorded request path is
   * `/v1/payment_intents/...` or `/v1/setup_intents/...`.
   */
  private fun verifyMicrodeposits(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val amounts = params.getArray("amounts")
    if (amounts != null && amounts.size() != 2) {
      return BridgeRunners.moduleResult { module, promise ->
        module.verifyMicrodeposits(
          fixture.boolean("isPaymentIntent"),
          requireNotNull(fixture.string("clientSecret")),
          params,
          promise,
        )
      }
    }
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    val urls = mutableListOf<String>()
    try {
      module.initialise(BridgeRunners.initialiseParams(), FakePromise())
      return withFailingStripeNetwork(module, urls) {
        module.verifyMicrodeposits(
          fixture.boolean("isPaymentIntent"),
          requireNotNull(fixture.string("clientSecret")),
          params,
          promise,
        )
        waitForRecordedUrl(urls, "verify_microdeposits")
        BridgeObservation(
          roots =
            mapOf(
              "result" to BridgeRunners.settledValue(promise),
              "isPaymentIntent" to isPaymentIntentFromUrls(urls, "verify_microdeposits"),
            ),
        )
      }
    } finally {
      module.invalidate()
      Stripe.appInfo = null
    }
  }

  /** Records Stripe request URLs and answers every call with a 400 stub. */
  private fun <T> withFailingStripeNetwork(
    module: StripeSdkModule,
    urls: MutableList<String>,
    block: () -> T,
  ): T {
    val stripe = requireNotNull(BridgeAssert.child(module, "stripe"))
    val repository = requireNotNull(BridgeAssert.child(stripe, "stripeRepository"))
    val field = repository.javaClass.getDeclaredField("stripeNetworkClient")
    field.isAccessible = true
    val original = field.get(repository)
    field.set(repository, FailingRecordingNetworkClient(urls))
    return try {
      block()
    } finally {
      field.set(repository, original)
    }
  }

  private fun waitForRecordedUrl(
    urls: List<String>,
    needle: String,
  ) {
    val deadline = System.currentTimeMillis() + 5_000
    while (urls.none { it.contains(needle) } && System.currentTimeMillis() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      Thread.sleep(10)
    }
  }

  private fun isPaymentIntentFromUrls(
    urls: List<String>,
    needle: String,
  ): Boolean? {
    val url = urls.firstOrNull { it.contains(needle) } ?: return null
    return when {
      url.contains("/payment_intents/") -> true
      url.contains("/setup_intents/") -> false
      else -> null
    }
  }

  private class FailingRecordingNetworkClient(
    private val urls: MutableList<String>,
  ) : StripeNetworkClient {
    override suspend fun executeRequest(request: StripeRequest): StripeResponse<String> {
      urls.add(request.url)
      return StripeResponse(
        400,
        """{"error":{"message":"bridge-contracts stub","type":"invalid_request_error"}}""",
        emptyMap(),
      )
    }

    override suspend fun executeRequestForFile(
      request: StripeRequest,
      outputFile: File,
    ): StripeResponse<File> {
      urls.add(request.url)
      return StripeResponse(400, outputFile, emptyMap())
    }
  }

  private fun collectBankAccount(fixture: BridgeFixture): BridgeObservation {
    val isPaymentIntent = fixture.boolean("isPaymentIntent")
    val params = requireNotNull(fixture.map("params"))
    val name =
      params
        .getMap("paymentMethodData")
        ?.getMap("billingDetails")
        ?.getString("name")
    if (name.isNullOrEmpty()) {
      return BridgeRunners.moduleResult { module, promise ->
        module.collectBankAccount(
          isPaymentIntent,
          requireNotNull(fixture.string("clientSecret")),
          params,
          promise,
        )
      }
    }
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val promise = FakePromise()
    try {
      module.initialise(BridgeRunners.initialiseParams(), FakePromise())
      module.collectBankAccount(
        isPaymentIntent,
        requireNotNull(fixture.string("clientSecret")),
        params,
        promise,
      )
      shadowOf(Looper.getMainLooper()).idle()
      val manager = BridgeAssert.child(module, "collectBankAccountLauncherManager")
      return BridgeObservation(
        roots =
          mapOf(
            "result" to BridgeRunners.settledValue(promise),
            "isPaymentIntent" to BridgeAssert.child(manager, "isPaymentIntent"),
          ),
      )
    } finally {
      module.invalidate()
    }
  }

  private fun handlePaymentsNextAction(fixture: BridgeFixture): BridgeObservation =
    BridgeRunners.paymentsModuleResult { module, promise ->
      module.handleNextAction(
        requireNotNull(fixture.string("paymentIntentClientSecret")),
        fixture.string("returnURL"),
        fixture.map("client"),
        promise,
      )
    }

  private fun handlePaymentsNextActionForSetup(fixture: BridgeFixture): BridgeObservation =
    BridgeRunners.paymentsModuleResult { module, promise ->
      module.handleNextActionForSetup(
        requireNotNull(fixture.string("setupIntentClientSecret")),
        fixture.string("returnURL"),
        fixture.map("client"),
        promise,
      )
    }

  private fun retrievePaymentsPaymentIntent(fixture: BridgeFixture): BridgeObservation =
    paymentsCallClientResult(fixture) { module, promise ->
      module.retrievePaymentIntent(
        requireNotNull(fixture.string("clientSecret")),
        fixture.map("client"),
        promise,
      )
    }

  private fun retrievePaymentsSetupIntent(fixture: BridgeFixture): BridgeObservation =
    paymentsCallClientResult(fixture) { module, promise ->
      module.retrieveSetupIntent(
        requireNotNull(fixture.string("clientSecret")),
        fixture.map("client"),
        promise,
      )
    }

  private fun createPaymentsTokenForCVCUpdate(fixture: BridgeFixture): BridgeObservation =
    paymentsCallClientResult(fixture) { module, promise ->
      module.createTokenForCVCUpdate(
        requireNotNull(fixture.string("cvc")),
        fixture.map("client"),
        promise,
      )
    }

  private fun paymentsCallClientResult(
    fixture: BridgeFixture,
    call: (StripePaymentsModule, FakePromise) -> Unit,
  ): BridgeObservation {
    val client = requireNotNull(fixture.map("client"))
    val publishableKey = requireNotNull(client.getString("publishableKey"))
    val stripeAccountId = client.getString("stripeAccountId")
    val callStripe = stubStripe("bridge-contracts stub")
    val processStripe = stubStripe("bridge-contracts process stub")
    val cache = callStripeCache()
    val passed = callClient(publishableKey, stripeAccountId)
    cache[passed] = callStripe
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context = paymentsBridgeContext({ module }, { paymentsModule })
    val saved = StripeClientHolder.installed()
    val savedGeneration = StripeClientHolder.snapshot().generation
    val savedCleared = StripeClientHolder.snapshot().cleared
    val savedConfiguration = runCatching { PaymentConfiguration.getInstance(context) }.getOrNull()
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    StripeClientHolder.install(context, processStripe, PROCESS_KEY, PROCESS_ACCOUNT)
    val promise = FakePromise()
    try {
      call(paymentsModule, promise)
      shadowOf(Looper.getMainLooper()).idle()
      val result = runBlocking { promise.resolveCalls.awaitItem().value }
      return BridgeObservation(
        roots =
          mapOf(
            "result" to result,
            "callClient" to usedCallClient(callStripe, processStripe, publishableKey, stripeAccountId),
          ),
      )
    } finally {
      cache.remove(passed)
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
      paymentsModule.invalidate()
    }
  }

  private fun stubStripe(message: String): Stripe =
    mock(
      Stripe::class.java,
      withSettings().defaultAnswer { invocation ->
        invocation.arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull()
          ?.onError(IllegalStateException(message))
        null
      },
    )

  private fun paymentsBridgeContext(
    module: () -> StripeSdkModule,
    paymentsModule: () -> StripePaymentsModule,
  ): BridgeReactContext =
    object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
      override fun <T : com.facebook.react.bridge.JavaScriptModule> getJSModule(
        jsInterface: Class<T>,
      ): T =
        requireNotNull(
          jsInterface.cast(
            com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter { _, _ -> },
          ),
        )

      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
        when {
          nativeModuleInterface.isInstance(module()) -> nativeModuleInterface.cast(module())
          nativeModuleInterface.isInstance(paymentsModule()) ->
            nativeModuleInterface.cast(paymentsModule())
          else -> null
        }
    }

  private fun usedCallClient(
    callStripe: Stripe,
    processStripe: Stripe,
    publishableKey: String,
    stripeAccountId: String?,
  ): Map<String, String?> =
    when {
      mockingDetails(callStripe).invocations.isNotEmpty() ->
        mapOf("publishableKey" to publishableKey, "stripeAccountId" to stripeAccountId)
      mockingDetails(processStripe).invocations.isNotEmpty() ->
        mapOf("publishableKey" to PROCESS_KEY, "stripeAccountId" to PROCESS_ACCOUNT)
      else -> mapOf("publishableKey" to null, "stripeAccountId" to null)
    }

  // Root tests cannot see the payments module's internal cache type.
  @Suppress("UNCHECKED_CAST")
  private fun callStripeCache(): MutableMap<Any, Stripe> {
    val cacheClass = Class.forName("com.reactnativestripesdk.CallStripeInstances")
    val field = cacheClass.getDeclaredField("instances")
    field.isAccessible = true
    val owner =
      runCatching { cacheClass.getField("INSTANCE").get(null) }.getOrNull()
    val map =
      if (java.lang.reflect.Modifier.isStatic(field.modifiers)) {
        field.get(null)
      } else {
        field.get(owner)
      }
    return map as MutableMap<Any, Stripe>
  }

  private fun callClient(
    publishableKey: String,
    stripeAccountId: String?,
  ): Any {
    val type = Class.forName("com.reactnativestripesdk.CallStripeInstances\$CallClient")
    val constructor = type.getDeclaredConstructor(String::class.java, String::class.java)
    constructor.isAccessible = true
    return constructor.newInstance(publishableKey, stripeAccountId)
  }

  // Root tests cannot see the payments module's internal builder.
  private fun buildPaymentSheetConfiguration(
    params: ReadableMap,
    context: Context,
  ): PaymentSheet.Configuration {
    val method =
      Class
        .forName("com.reactnativestripesdk.PaymentSheetManagerKt")
        .getDeclaredMethod(
          "buildPaymentSheetConfiguration",
          ReadableMap::class.java,
          Context::class.java,
        )
    method.isAccessible = true
    return method.invoke(null, params, context) as PaymentSheet.Configuration
  }
}
