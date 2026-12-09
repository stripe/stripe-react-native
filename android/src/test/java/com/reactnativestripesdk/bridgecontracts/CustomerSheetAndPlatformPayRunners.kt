package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import android.os.SystemClock
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.GooglePayLauncherManager
import com.reactnativestripesdk.GooglePayRequestHelper
import com.reactnativestripesdk.ReactNativeCustomerAdapter
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.customersheet.buildCustomerSheetConfiguration
import com.reactnativestripesdk.setHolderFields
import com.reactnativestripesdk.withInstalledClient
import com.stripe.android.GooglePayJsonFactory
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.customersheet.CustomerSheet
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import org.json.JSONArray
import org.json.JSONObject
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers
import java.util.concurrent.TimeUnit

/** ReactNativeCustomerAdapter looks StripePaymentsModule up from its context, which needs a CatalystInstance. */
internal class ModuleReactContext : BridgeReactContext(RuntimeEnvironment.getApplication()) {
  var module: NativeModule? = null

  @Suppress("UNCHECKED_CAST")
  override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? = module as T?
}

internal object CustomerSheetAndPlatformPayRunners {
  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripePayments.initCustomerSheet" to ::initCustomerSheet,
      "StripePayments.presentCustomerSheet" to { fixture ->
        val params = requireNotNull(fixture.map("params"))
        val looper = shadowOf(Looper.getMainLooper())
        var scheduledWithoutSheet = 0
        val observation =
          BridgeRunners.moduleResult { module, promise ->
            idle()
            val pendingBefore = looper.nextScheduledTaskTime
            module.presentCustomerSheet(params, promise)
            idle()
            if (looper.nextScheduledTaskTime != pendingBefore) scheduledWithoutSheet = 1
          }
        BridgeObservation(
          observation.roots +
            ("timeout" to presentedSheetTimeout(params) + ("withoutSheet" to scheduledWithoutSheet)),
          observation.aliases,
        )
      },
      "StripePayments.customerAdapterFetchPaymentMethodsCallback" to ::fetchPaymentMethodsCallback,
      "StripePayments.customerAdapterCallbackFailed" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.customerAdapterCallbackFailed(
            requireNotNull(fixture.string("callback")),
            requireNotNull(fixture.string("message")),
            promise,
          )
        }
      },
      "StripePayments.customerAdapterAttachPaymentMethodCallback" to { fixture ->
        adapterCallback { module, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.attachPaymentMethodCallback = deferred
          module.customerAdapterResults.beginAttach(adapter, deferred)
          module.customerAdapterAttachPaymentMethodCallback(requireNotNull(fixture.map("paymentMethod")), promise)
          deferred
        }
      },
      "StripePayments.customerAdapterDetachPaymentMethodCallback" to { fixture ->
        adapterCallback { module, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.detachPaymentMethodCallback = deferred
          module.customerAdapterResults.beginDetach(adapter, deferred)
          module.customerAdapterDetachPaymentMethodCallback(requireNotNull(fixture.map("paymentMethod")), promise)
          deferred
        }
      },
      "StripePayments.clientSecretProviderCustomerSessionClientSecretCallback" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.clientSecretProviderCustomerSessionClientSecretCallback(
            requireNotNull(fixture.map("customerSessionClientSecret")),
            promise,
          )
        }
      },
      "StripePayments.isPlatformPaySupported" to { fixture ->
        withModule { module, _ ->
          module.isPlatformPaySupported(fixture.map("params"), FakePromise())
          idle()
          BridgeObservation(
            roots = mapOf("googlePayLauncher" to BridgeAssert.child(module, "googlePayPaymentMethodLauncherManager")),
          )
        }
      },
      "StripePayments.createPlatformPayPaymentMethod" to { fixture ->
        val context = BridgeReactContext(RuntimeEnvironment.getApplication())
        PaymentConfiguration.init(context, BridgeRunners.PUBLISHABLE_KEY)
        val googlePay = requireNotNull(fixture.map("params")?.getMap("googlePay"))
        val request = GooglePayRequestHelper.createPaymentDataRequestJson(GooglePayJsonFactory(context), googlePay)
        BridgeObservation(roots = mapOf("googlePayRequest" to jsonValue(request)))
      },
      "StripePayments.confirmPlatformPay" to { fixture ->
        fixture.map("client")?.let { confirmPlatformPayWithClient(fixture, it) } ?: googlePayLauncher(fixture)
      },
    )

  private fun googlePayLauncher(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val manager =
      GooglePayLauncherManager(
        context,
        requireNotNull(fixture.string("clientSecret")),
        if (fixture.boolean("isPaymentIntent")) {
          GooglePayLauncherManager.Mode.ForPayment
        } else {
          GooglePayLauncherManager.Mode.ForSetup
        },
        requireNotNull(fixture.map("params")?.getMap("googlePay")),
        clientMismatchError = { null },
      ) { _, _ -> }
    return BridgeObservation(roots = mapOf("googlePayLauncher" to manager))
  }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()

  /**
   * Confirms through the module with the runners' process client installed. The roots are what
   * the call resolved before presenting, and the Google Pay launcher manager it built, if any.
   */
  private fun confirmPlatformPayWithClient(
    fixture: BridgeFixture,
    client: ReadableMap,
  ): BridgeObservation =
    withInstalledClient(BridgeRunners.PUBLISHABLE_KEY) {
      val savedStripe = StripeClientHolder.stripe
      StripeClientHolder.install(
        RuntimeEnvironment.getApplication(),
        mock(Stripe::class.java),
        BridgeRunners.PUBLISHABLE_KEY,
        StripeClientHolder.stripeAccountId,
      )
      try {
        withModule { module, _ ->
          val promise = FakePromise()
          module.confirmPlatformPay(
            requireNotNull(fixture.string("clientSecret")),
            requireNotNull(fixture.map("params")),
            fixture.boolean("isPaymentIntent"),
            client,
            promise,
          )
          idle()
          BridgeObservation(
            roots =
              mapOf(
                "result" to BridgeRunners.settledValue(promise),
                "googlePayLauncher" to BridgeAssert.child(module, "googlePayLauncherManager"),
              ),
          )
        }
      } finally {
        setHolderFields(stripe = savedStripe)
      }
    }

  /**
   * presentCustomerSheet with a sheet initialised: the delay the manager posts its timeout with.
   * present queues onPresent through UiThreadUtil.runOnUiThread, a postDelayed of 0, and the
   * timeout is posted from onPresent. idleFor(0) runs tasks already due so that post happens,
   * and leaves the timeout message queued. postDelayed stores uptime plus the delay, so a
   * message within 1ms of the fixture timeout is that post. The reported delay
   * is the fixture timeout. Read it before [idle], which runs the timeout task. The sheet is a
   * mock, since presenting it needs the network.
   */
  private fun presentedSheetTimeout(params: ReadableMap): Map<String, Any?> {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), FakePromise(), null)
    val sheet = mock(CustomerSheet::class.java)
    manager.javaClass.getDeclaredField("customerSheet").apply { isAccessible = true }.set(manager, sheet)
    val module = StripePaymentsModule(context)
    module.javaClass.getDeclaredField("customerSheetManager").apply { isAccessible = true }.set(module, manager)
    ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    try {
      module.presentCustomerSheet(params, FakePromise())
      // Due tasks only. idle() would also run the timeout this post is about to queue.
      shadowOf(Looper.getMainLooper()).idleFor(0, TimeUnit.MILLISECONDS)
      val timeout = params.getDouble("timeout").toLong()
      val messageClock = SystemClock.uptimeMillis()
      val scheduledMillis =
        generateSequence(
          ReflectionHelpers.callInstanceMethod<android.os.Message?>(
            shadowOf(Looper.getMainLooper().queue),
            "getMessages",
          ),
        ) { ReflectionHelpers.getField<android.os.Message?>(it, "next") }
          .map { it.getWhen() - messageClock }
          .filter { it - timeout in -1L..1L }
          .map { timeout }
          .single()
      idle()
      verify(sheet).present()
      return mapOf("scheduledMillis" to scheduledMillis)
    } finally {
      module.invalidate()
    }
  }

  /** org.json values as plain maps and lists, so dot paths resolve into them. */
  private fun jsonValue(value: Any?): Any? =
    when (value) {
      is JSONObject -> value.keys().asSequence().associateWith { jsonValue(value.get(it)) }
      is JSONArray -> List(value.length()) { jsonValue(value.get(it)) }
      JSONObject.NULL -> null
      else -> value
    }

  private fun <T> withModule(run: (StripePaymentsModule, BridgeReactContext) -> T): T {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    try {
      return run(module, context)
    } finally {
      module.invalidate()
    }
  }

  /** Initializes through the manager the module creates, with the runners' process client installed. */
  private fun initCustomerSheet(fixture: BridgeFixture): BridgeObservation =
    withInstalledClient(BridgeRunners.PUBLISHABLE_KEY) { initCustomerSheetWithInstalledClient(fixture) }

  private fun initCustomerSheetWithInstalledClient(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val overrides = requireNotNull(fixture.map("customerAdapterOverrides"))
    val context = ModuleReactContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val promise = FakePromise()
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val manager =
      CustomerSheetManager(
        context,
        params,
        overrides,
        promise,
        ProcessClientGuard.callClientOrNull(fixture.map("client")),
      )
    try {
      manager.create()
      idle()
      return BridgeObservation(
        roots =
          mapOf(
            "result" to BridgeRunners.settledValue(promise),
            "configuration" to runCatching { buildCustomerSheetConfiguration(params, context) }.getOrNull(),
            "customerAdapter" to manager.customerAdapter,
            "intentConfiguration" to manager.customerSessionProvider?.intentConfiguration,
          ),
      )
    } finally {
      manager.destroy()
      idle()
      module.invalidate()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  /**
   * Initializes CustomerSheet with an ephemeral key and every adapter override, with the
   * runners' process client installed. [deliver] must enqueue the deferred on
   * [StripePaymentsModule.customerAdapterResults] before invoking the callback: the module polls
   * that queue, then completes the deferred with the payment method from the fixture.
   */
  private fun adapterCallback(
    deliver: (StripePaymentsModule, ReactNativeCustomerAdapter, FakePromise) -> CompletableDeferred<*>,
  ): BridgeObservation =
    withInstalledClient(BridgeRunners.PUBLISHABLE_KEY) {
      adapterCallbackWithInstalledClient(deliver)
    }

  private fun adapterCallbackWithInstalledClient(
    deliver: (StripePaymentsModule, ReactNativeCustomerAdapter, FakePromise) -> CompletableDeferred<*>,
  ): BridgeObservation {
    val context = ModuleReactContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val overrides = JavaOnlyMap()
    for (name in ADAPTER_OVERRIDES) overrides.putBoolean(name, true)
    val manager =
      CustomerSheetManager(
        context,
        JavaOnlyMap.of(
          "merchantDisplayName",
          "Bridge Contracts, Inc.",
          "customerId",
          "cus_bridge_contracts",
          "customerEphemeralKeySecret",
          "ek_test_bridge_contracts",
        ),
        overrides,
        FakePromise(),
        null,
      )
    try {
      manager.create()
      idle()
      // StripePaymentsModule.initCustomerSheet stores the manager here after its own init check.
      StripePaymentsModule::class.java.getDeclaredField("customerSheetManager").apply {
        isAccessible = true
        set(module, manager)
      }
      val adapter = requireNotNull(manager.customerAdapter) { "CustomerSheet did not build an adapter" }
      val promise = FakePromise()
      val deferred = deliver(module, adapter, promise)
      idle()
      return BridgeObservation(
        roots =
          mapOf(
            "result" to BridgeRunners.settledValue(promise),
            "delivered" to deferred.completedOrNull(),
          ),
        aliases = PAYMENT_METHOD_ALIASES,
      )
    } finally {
      manager.destroy()
      idle()
      module.invalidate()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  private fun fetchPaymentMethodsCallback(fixture: BridgeFixture): BridgeObservation {
    val paymentMethods = requireNotNull(fixture.array("paymentMethods"))
    if (paymentMethods.size() == 0) {
      return BridgeRunners.moduleResult { module, promise ->
        module.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
      }
    }
    return adapterCallback { module, adapter, promise ->
      val deferred = CompletableDeferred<List<PaymentMethod>>()
      adapter.fetchPaymentMethodsCallback = deferred
      module.customerAdapterResults.beginFetch(adapter, deferred)
      module.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
      deferred
    }
  }

  @OptIn(ExperimentalCoroutinesApi::class)
  private fun CompletableDeferred<*>.completedOrNull(): Any? = if (isCompleted) getCompleted() else null

  private val ADAPTER_OVERRIDES =
    listOf(
      "fetchPaymentMethods",
      "attachPaymentMethod",
      "detachPaymentMethod",
      "setSelectedPaymentOption",
      "fetchSelectedPaymentOption",
      "setupIntentClientSecretForCustomerAttach",
    )

  private val PAYMENT_METHOD_ALIASES =
    mapOf(
      "delivered.0.card.expMonth" to "delivered.0.card.expiryMonth",
      "delivered.0.card.expYear" to "delivered.0.card.expiryYear",
    )
}
