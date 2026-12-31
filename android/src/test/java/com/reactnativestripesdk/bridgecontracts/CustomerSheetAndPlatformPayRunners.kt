package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.GooglePayLauncherManager
import com.reactnativestripesdk.GooglePayRequestHelper
import com.reactnativestripesdk.ReactNativeCustomerAdapter
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.StripeSdkModule
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.customersheet.buildCustomerSheetConfiguration
import com.reactnativestripesdk.withInstalledClient
import com.stripe.android.GooglePayJsonFactory
import com.stripe.android.PaymentConfiguration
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
  var paymentsModule: NativeModule? = null

  override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
    sequenceOf(module, paymentsModule)
      .firstOrNull { nativeModuleInterface.isInstance(it) }
      ?.let { nativeModuleInterface.cast(it) }
}

internal object CustomerSheetAndPlatformPayRunners {
  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeSdk.initCustomerSheet" to ::initCustomerSheet,
      "StripePayments.initCustomerSheet" to ::initCustomerSheet,
      "StripeSdk.presentCustomerSheet" to { fixture -> presentCustomerSheet(fixture, payments = false) },
      "StripePayments.presentCustomerSheet" to { fixture -> presentCustomerSheet(fixture, payments = true) },
      "StripeSdk.customerAdapterFetchPaymentMethodsCallback" to ::fetchPaymentMethodsCallback,
      "StripePayments.customerAdapterFetchPaymentMethodsCallback" to ::fetchPaymentMethodsCallback,
      "StripeSdk.customerAdapterAttachPaymentMethodCallback" to { fixture ->
        adapterCallback { module, _, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.attachPaymentMethodCallback = deferred
          module.customerAdapterAttachPaymentMethodCallback(
            requireNotNull(fixture.map("paymentMethod")),
            promise,
          )
          deferred
        }
      },
      "StripePayments.customerAdapterAttachPaymentMethodCallback" to { fixture ->
        adapterCallback { _, paymentsModule, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.attachPaymentMethodCallback = deferred
          paymentsModule.customerAdapterAttachPaymentMethodCallback(
            requireNotNull(fixture.map("paymentMethod")),
            promise,
          )
          deferred
        }
      },
      "StripeSdk.customerAdapterDetachPaymentMethodCallback" to { fixture ->
        adapterCallback { module, _, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.detachPaymentMethodCallback = deferred
          module.customerAdapterDetachPaymentMethodCallback(
            requireNotNull(fixture.map("paymentMethod")),
            promise,
          )
          deferred
        }
      },
      "StripePayments.customerAdapterDetachPaymentMethodCallback" to { fixture ->
        adapterCallback { _, paymentsModule, adapter, promise ->
          val deferred = CompletableDeferred<PaymentMethod>()
          adapter.detachPaymentMethodCallback = deferred
          paymentsModule.customerAdapterDetachPaymentMethodCallback(
            requireNotNull(fixture.map("paymentMethod")),
            promise,
          )
          deferred
        }
      },
      "StripeSdk.clientSecretProviderCustomerSessionClientSecretCallback" to { fixture ->
        BridgeRunners.moduleResult { module, promise ->
          module.clientSecretProviderCustomerSessionClientSecretCallback(
            requireNotNull(fixture.map("customerSessionClientSecret")),
            promise,
          )
        }
      },
      "StripePayments.clientSecretProviderCustomerSessionClientSecretCallback" to { fixture ->
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.clientSecretProviderCustomerSessionClientSecretCallback(
            requireNotNull(fixture.map("customerSessionClientSecret")),
            promise,
          )
        }
      },
      "StripeSdk.isPlatformPaySupported" to { fixture ->
        withModule { module, context ->
          module.isPlatformPaySupported(fixture.map("params"), FakePromise())
          idle()
          val payments = requireNotNull(context.getNativeModule(StripePaymentsModule::class.java))
          BridgeObservation(
            roots = mapOf("googlePayLauncher" to BridgeAssert.child(payments, "googlePayPaymentMethodLauncherManager")),
          )
        }
      },
      "StripePayments.isPlatformPaySupported" to { fixture ->
        withModule { _, context ->
          val payments = requireNotNull(context.getNativeModule(StripePaymentsModule::class.java))
          payments.isPlatformPaySupported(fixture.map("params"), FakePromise())
          idle()
          BridgeObservation(
            roots = mapOf("googlePayLauncher" to BridgeAssert.child(payments, "googlePayPaymentMethodLauncherManager")),
          )
        }
      },
      "StripeSdk.createPlatformPayPaymentMethod" to { fixture ->
        val context = BridgeReactContext(RuntimeEnvironment.getApplication())
        PaymentConfiguration.init(context, BridgeRunners.PUBLISHABLE_KEY)
        val googlePay = requireNotNull(fixture.map("params")?.getMap("googlePay"))
        val request = googlePayRequestJson(context, googlePay)
        BridgeObservation(roots = mapOf("googlePayRequest" to jsonValue(request)))
      },
      "StripePayments.createPlatformPayPaymentMethod" to { fixture ->
        val context = BridgeReactContext(RuntimeEnvironment.getApplication())
        PaymentConfiguration.init(context, BridgeRunners.PUBLISHABLE_KEY)
        val googlePay = requireNotNull(fixture.map("params")?.getMap("googlePay"))
        val request = googlePayRequestJson(context, googlePay)
        BridgeObservation(roots = mapOf("googlePayRequest" to jsonValue(request)))
      },
      "StripeSdk.confirmPlatformPay" to { fixture -> googlePayLauncher(fixture) },
      "StripePayments.confirmPlatformPay" to { fixture -> googlePayLauncher(fixture) },
    )

  /**
   * `createPaymentDataRequestJson` is internal to the payments module. The root
   * fixture runner lives in another Gradle module, so it invokes that helper
   * without widening the production API.
   */
  private fun googlePayRequestJson(
    context: BridgeReactContext,
    googlePay: ReadableMap,
  ): JSONObject {
    val companion = GooglePayRequestHelper.Companion
    val method =
      companion.javaClass.declaredMethods.first {
        it.name.startsWith("createPaymentDataRequestJson") && it.parameterCount == 2
      }
    method.isAccessible = true
    return method.invoke(companion, GooglePayJsonFactory(context), googlePay) as JSONObject
  }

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
      ) { _, _ -> }
    return BridgeObservation(roots = mapOf("googlePayLauncher" to manager))
  }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()

  private fun presentCustomerSheet(
    fixture: BridgeFixture,
    payments: Boolean,
  ): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val looper = shadowOf(Looper.getMainLooper())
    var scheduledWithoutSheet = 0
    val observation =
      if (payments) {
        BridgeRunners.paymentsModuleResult { module, promise ->
          idle()
          val pendingBefore = looper.nextScheduledTaskTime
          module.presentCustomerSheet(params, promise)
          idle()
          if (looper.nextScheduledTaskTime != pendingBefore) scheduledWithoutSheet = 1
        }
      } else {
        BridgeRunners.moduleResult { module, promise ->
          idle()
          val pendingBefore = looper.nextScheduledTaskTime
          module.presentCustomerSheet(params, promise)
          idle()
          if (looper.nextScheduledTaskTime != pendingBefore) scheduledWithoutSheet = 1
        }
      }
    return BridgeObservation(
      observation.roots +
        ("timeout" to presentedSheetTimeout(params) + ("withoutSheet" to scheduledWithoutSheet)),
      observation.aliases,
    )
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
    val manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), FakePromise())
    val sheet = mock(CustomerSheet::class.java)
    manager.javaClass.getDeclaredField("customerSheet").apply { isAccessible = true }.set(manager, sheet)
    val paymentsModule = StripePaymentsModule(context)
    paymentsModule.javaClass.getDeclaredField("customerSheetManager").apply {
      isAccessible = true
    }.set(paymentsModule, manager)
    ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    try {
      paymentsModule.presentCustomerSheet(params, FakePromise())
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
      paymentsModule.invalidate()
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

  private fun <T> withModule(run: (StripeSdkModule, BridgeReactContext) -> T): T {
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
    try {
      return run(module, context)
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
    }
  }

  /** Initializes through the module named by the fixture key, with the runners' process client installed. */
  private fun initCustomerSheet(fixture: BridgeFixture): BridgeObservation =
    withInstalledClient(BridgeRunners.PUBLISHABLE_KEY) { initCustomerSheetWithInstalledClient(fixture) }

  private fun initCustomerSheetWithInstalledClient(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val overrides = requireNotNull(fixture.map("customerAdapterOverrides"))
    val context = ModuleReactContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val activity = host.get()
    val content = activity.findViewById<ViewGroup>(android.R.id.content)
    listOf(activity.window.decorView, content).forEach { root ->
      root.setViewTreeLifecycleOwner(activity)
      root.setViewTreeSavedStateRegistryOwner(activity)
      root.setViewTreeViewModelStoreOwner(activity)
    }
    val promise = FakePromise()
    context.onHostResume(activity)
    val module = StripeSdkModule(context).also { context.module = it }
    val paymentsModule = StripePaymentsModule(context).also { context.paymentsModule = it }
    try {
      if (fixture.method.startsWith("StripePayments.")) {
        paymentsModule.initCustomerSheet(params, overrides, promise)
      } else {
        module.initCustomerSheet(params, overrides, promise)
      }
      idle()
      val manager =
        paymentsModule.javaClass.getDeclaredField("customerSheetManager").apply {
          isAccessible = true
        }.get(paymentsModule) as CustomerSheetManager?
      return BridgeObservation(
        roots =
          mapOf(
            "result" to BridgeRunners.settledValue(promise),
            "configuration" to runCatching { buildCustomerSheetConfiguration(params, context) }.getOrNull(),
            "customerAdapter" to manager?.customerAdapter,
            "intentConfiguration" to manager?.customerSessionProvider?.intentConfiguration,
          ),
      )
    } finally {
      idle()
      module.invalidate()
      paymentsModule.invalidate()
      idle()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  /**
   * Builds a CustomerSheet manager with an ephemeral key and every adapter override,
   * stores it on the payments module, then lets [deliver] install the deferred the
   * adapter would await and call the module named by the fixture key.
   */
  private fun adapterCallback(
    deliver: (StripeSdkModule, StripePaymentsModule, ReactNativeCustomerAdapter, FakePromise) -> CompletableDeferred<*>,
  ): BridgeObservation =
    withInstalledClient(BridgeRunners.PUBLISHABLE_KEY) {
      adapterCallbackWithInstalledClient(deliver)
    }

  private fun adapterCallbackWithInstalledClient(
    deliver: (StripeSdkModule, StripePaymentsModule, ReactNativeCustomerAdapter, FakePromise) -> CompletableDeferred<*>,
  ): BridgeObservation {
    val context = ModuleReactContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val module = StripeSdkModule(context).also { context.module = it }
    val paymentsModule = StripePaymentsModule(context).also { context.paymentsModule = it }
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
      )
    try {
      manager.create()
      idle()
      // StripePaymentsModule.initCustomerSheet stores the manager here after its own init check.
      StripePaymentsModule::class.java.getDeclaredField("customerSheetManager").apply {
        isAccessible = true
        set(paymentsModule, manager)
      }
      val adapter = requireNotNull(manager.customerAdapter) { "CustomerSheet did not build an adapter" }
      val promise = FakePromise()
      val deferred = deliver(module, paymentsModule, adapter, promise)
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
      paymentsModule.invalidate()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  private fun fetchPaymentMethodsCallback(fixture: BridgeFixture): BridgeObservation {
    val paymentMethods = requireNotNull(fixture.array("paymentMethods"))
    if (paymentMethods.size() == 0) {
      return if (fixture.method.startsWith("StripePayments.")) {
        BridgeRunners.paymentsModuleResult { module, promise ->
          module.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
        }
      } else {
        BridgeRunners.moduleResult { module, promise ->
          module.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
        }
      }
    }
    return adapterCallback { module, paymentsModule, adapter, promise ->
      val deferred = CompletableDeferred<List<PaymentMethod>>()
      adapter.fetchPaymentMethodsCallback = deferred
      if (fixture.method.startsWith("StripePayments.")) {
        paymentsModule.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
      } else {
        module.customerAdapterFetchPaymentMethodsCallback(paymentMethods, promise)
      }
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
