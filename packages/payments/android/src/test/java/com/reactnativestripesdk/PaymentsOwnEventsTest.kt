package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.utils.readableArrayOf
import com.stripe.android.Stripe
import com.stripe.android.customersheet.CustomerAdapter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class PaymentsOwnEventsTest {
  @Test
  fun typedCustomerSheetQuestionsDoNotReachTheOldEmitter() = adapterTest {
    assertFetch(usesTypedEvents = true)
  }

  @Test
  fun oldCustomerSheetQuestionsReachTheOldEmitter() = adapterTest {
    assertFetch(usesTypedEvents = false)
  }

  @Test
  fun customerSheetRoutingFollowsTheLatestInitWhenPackagesAlternate() = adapterTest {
    runWithInstalledClient { fixture ->
      fixture.initThroughModule(usesTypedEvents = true)
      askCurrentSheet(fixture)
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.typedEvents)
      assertTrue(fixture.oldEvents.isEmpty())

      fixture.initThroughModule(usesTypedEvents = false)
      askCurrentSheet(fixture)
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.oldEvents)
      assertTrue(fixture.typedEvents.isEmpty())

      fixture.initThroughModule(usesTypedEvents = true)
      askCurrentSheet(fixture)
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.typedEvents)
      assertTrue(fixture.oldEvents.isEmpty())
    }
  }

  @Test
  fun eachCustomerSheetAdapterQuestionUsesTheChosenEmitter() = adapterTest {
    for (usesTypedEvents in listOf(true, false)) {
      assertAdapterQuestions(usesTypedEvents)
    }
  }

  @Test
  fun eachCustomerSessionQuestionUsesTheChosenEmitter() = adapterTest {
    for (usesTypedEvents in listOf(true, false)) {
      assertSessionQuestions(usesTypedEvents)
    }
  }

  @Test
  fun initCustomerSheetPassesTypedEventsThroughTheModule() = adapterTest {
    runWithInstalledClient { fixture ->
      fixture.initThroughModule(usesTypedEvents = true)
      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(fixture.module, "customerSheetManager"))
      val adapter = checkNotNull(manager.customerAdapter)
      val job = async { runCatching { adapter.retrievePaymentMethods() } }
      runCurrent()
      shadowOf(Looper.getMainLooper()).idle()
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.typedEvents)
      assertTrue(fixture.oldEvents.isEmpty())
      job.cancel()
    }
  }

  @Test
  fun initCustomerSheetWithoutTypedEventsKeepsTheOldEmitter() = adapterTest {
    runWithInstalledClient { fixture ->
      fixture.initThroughModule(usesTypedEvents = false)
      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(fixture.module, "customerSheetManager"))
      val adapter = checkNotNull(manager.customerAdapter)
      val job = async { runCatching { adapter.retrievePaymentMethods() } }
      runCurrent()
      shadowOf(Looper.getMainLooper()).idle()
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.oldEvents)
      assertTrue(fixture.typedEvents.isEmpty())
      job.cancel()
    }
  }

  @Test
  fun failedInitKeepsThePreviousCustomerSheetEmitter() = adapterTest {
    runWithInstalledClient { fixture ->
      fixture.initThroughModule(usesTypedEvents = true)
      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(fixture.module, "customerSheetManager"))
      val failed = FakePromise()
      fixture.module.initCustomerSheet(
        JavaOnlyMap.of(
          "customerId",
          "cus_test",
          "customerEphemeralKeySecret",
          "ek_test",
          "intentConfiguration",
          JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
        ),
        JavaOnlyMap(),
        null,
        false,
        failed,
      )
      shadowOf(Looper.getMainLooper()).idle()
      val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
      assertTrue(failedResult.hasKey("error"))
      assertEquals(
        manager,
        ReflectionHelpers.getField<CustomerSheetManager?>(fixture.module, "customerSheetManager"),
      )

      fixture.typedEvents.clear()
      fixture.oldEvents.clear()
      val adapter = checkNotNull(manager.customerAdapter)
      val job = async { runCatching { adapter.retrievePaymentMethods() } }
      runCurrent()
      shadowOf(Looper.getMainLooper()).idle()
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.typedEvents)
      assertTrue(fixture.oldEvents.isEmpty())
      job.cancel()
    }
  }

  private suspend fun TestScope.assertAdapterQuestions(usesTypedEvents: Boolean) {
    val fixture = CustomerFixture()
    val adapter = fixture.adapter(usesTypedEvents, allOverrides = true)
    val asks =
      listOf<Pair<String, suspend () -> Unit>>(
        "onCustomerAdapterFetchPaymentMethodsCallback" to { adapter.retrievePaymentMethods() },
        "onCustomerAdapterAttachPaymentMethodCallback" to { adapter.attachPaymentMethod("pm_1") },
        "onCustomerAdapterDetachPaymentMethodCallback" to { adapter.detachPaymentMethod("pm_1") },
        "onCustomerAdapterSetSelectedPaymentOptionCallback" to {
          adapter.setSelectedPaymentOption(null)
        },
        "onCustomerAdapterFetchSelectedPaymentOptionCallback" to {
          adapter.retrieveSelectedPaymentOption()
        },
        "onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback" to {
          adapter.setupIntentClientSecretForCustomerAttach()
        },
      )
    for ((name, ask) in asks) {
      fixture.oldEvents.clear()
      fixture.typedEvents.clear()
      val job = async { runCatching { ask() } }
      runCurrent()
      shadowOf(android.os.Looper.getMainLooper()).idle()
      if (usesTypedEvents) {
        assertEquals(listOf(name), fixture.typedEvents)
        assertFalse("$name reached the old emitter", fixture.oldEvents.contains(name))
      } else {
        assertEquals(listOf(name), fixture.oldEvents)
        assertTrue("$name reached the typed emitter", fixture.typedEvents.isEmpty())
      }
      job.cancel()
    }
    fixture.close()
  }

  private suspend fun TestScope.assertSessionQuestions(usesTypedEvents: Boolean) {
    val fixture = CustomerFixture()
    val provider =
      ReactNativeCustomerSessionProvider(
        fixture.context,
        mock(com.stripe.android.customersheet.CustomerSheet.IntentConfiguration::class.java),
        fixture.manager.customerSheetRequests,
        usesTypedEvents,
      )
    val setup = async { runCatching { provider.provideSetupIntentClientSecret("cus_test") } }
    runCurrent()
    if (usesTypedEvents) {
      assertEquals(listOf("onCustomerSessionProviderSetupIntentClientSecret"), fixture.typedEvents)
      assertFalse(fixture.oldEvents.contains("onCustomerSessionProviderSetupIntentClientSecret"))
    } else {
      assertEquals(listOf("onCustomerSessionProviderSetupIntentClientSecret"), fixture.oldEvents)
      assertTrue(fixture.typedEvents.isEmpty())
    }
    setup.cancel()

    fixture.oldEvents.clear()
    fixture.typedEvents.clear()
    val session = async { runCatching { provider.providesCustomerSessionClientSecret() } }
    runCurrent()
    shadowOf(android.os.Looper.getMainLooper()).idle()
    if (usesTypedEvents) {
      assertEquals(
        listOf("onCustomerSessionProviderCustomerSessionClientSecret"),
        fixture.typedEvents,
      )
      assertFalse(
        fixture.oldEvents.contains("onCustomerSessionProviderCustomerSessionClientSecret"),
      )
    } else {
      assertEquals(
        listOf("onCustomerSessionProviderCustomerSessionClientSecret"),
        fixture.oldEvents,
      )
      assertTrue(fixture.typedEvents.isEmpty())
    }
    provider.invalidate()
    runCurrent()
    session.cancel()
    fixture.close()
  }

  private suspend fun TestScope.askCurrentSheet(fixture: CustomerFixture) {
    fixture.oldEvents.clear()
    fixture.typedEvents.clear()
    val manager =
      checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(fixture.module, "customerSheetManager"))
    val adapter = checkNotNull(manager.customerAdapter)
    val job = async { adapter.retrievePaymentMethods() }
    runCurrent()
    shadowOf(Looper.getMainLooper()).idle()
    job.cancel()
  }

  private suspend fun TestScope.assertFetch(usesTypedEvents: Boolean) {
    val fixture = CustomerFixture()
    val job = async { fixture.askFetch(usesTypedEvents) }
    runCurrent()
    if (usesTypedEvents) {
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.typedEvents)
      assertTrue(fixture.oldEvents.isEmpty())
    } else {
      assertEquals(listOf("onCustomerAdapterFetchPaymentMethodsCallback"), fixture.oldEvents)
      assertTrue(fixture.typedEvents.isEmpty())
    }
    fixture.finishOpenRequests()
    runCurrent()
    job.cancel()
    fixture.close()
  }

  private fun adapterTest(block: suspend TestScope.() -> Unit) =
    runTest {
      Dispatchers.setMain(StandardTestDispatcher(testScheduler))
      try {
        block()
      } finally {
        Dispatchers.resetMain()
      }
    }

  private suspend fun TestScope.runWithInstalledClient(block: suspend (CustomerFixture) -> Unit) {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    val fixture = CustomerFixture()
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_customer_sheet"),
      "pk_test_customer_sheet",
      null,
    )
    fixture.module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    fixture.context.onHostResume(activityController.get())
    try {
      block(fixture)
    } finally {
      fixture.module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      fixture.context.onHostPause()
      fixture.context.onHostDestroy()
      fixture.context.destroy()
      destroyActivity(activityController)
      StripeClientHolder.clear()
      fixture.close()
    }
  }

  private fun destroyActivity(activityController: ActivityController<FragmentActivity>) {
    if (!activityController.get().isDestroyed) {
      activityController.pause().stop().destroy()
    }
  }

  private class CustomerFixture {
    val oldEvents = mutableListOf<String>()
    val typedEvents = mutableListOf<String>()
    lateinit var module: StripePaymentsModule
    val context: BridgeReactContext =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          if (nativeModuleInterface.isInstance(module)) nativeModuleInterface.cast(module) else null

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(jsInterface.cast(emitter))
      }
    private val emitter =
      object : DeviceEventManagerModule.RCTDeviceEventEmitter {
        override fun emit(eventName: String, data: Any?) {
          oldEvents.add(eventName)
        }
      }
    val manager: CustomerSheetManager

    init {
      module = recordingPaymentsModule(context, typedEvents)
      manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), mock(Promise::class.java))
      ReflectionHelpers.setField(module, "customerSheetManager", manager)
    }

    fun adapter(
      usesTypedEvents: Boolean,
      allOverrides: Boolean = false,
    ) = ReactNativeCustomerAdapter(
      context,
      mock(CustomerAdapter::class.java),
      true,
      allOverrides,
      allOverrides,
      allOverrides,
      allOverrides,
      allOverrides,
      manager.customerSheetRequests,
      usesTypedEvents,
    )

    suspend fun askFetch(usesTypedEvents: Boolean) {
      oldEvents.clear()
      typedEvents.clear()
      val adapter = adapter(usesTypedEvents)
      manager.customerAdapter = adapter
      runCatching { adapter.retrievePaymentMethods() }
    }

    fun initThroughModule(usesTypedEvents: Boolean) {
      val init = FakePromise()
      module.initCustomerSheet(
        JavaOnlyMap.of(
          "merchantDisplayName",
          "Customer Sheet present test",
          "customerId",
          "cus_test",
          "customerEphemeralKeySecret",
          "ek_test",
        ),
        JavaOnlyMap.of("fetchPaymentMethods", true),
        null,
        usesTypedEvents,
        init,
      )
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun finishOpenRequests() {
      manager.customerSheetRequests.failAll("done")
    }

    fun close() {
      manager.destroy()
    }
  }
}

private val generatedCustomerEvents =
  mapOf(
    "emitOnCustomerAdapterFetchPaymentMethodsCallback" to
      "onCustomerAdapterFetchPaymentMethodsCallback",
    "emitOnCustomerAdapterAttachPaymentMethodCallback" to
      "onCustomerAdapterAttachPaymentMethodCallback",
    "emitOnCustomerAdapterDetachPaymentMethodCallback" to
      "onCustomerAdapterDetachPaymentMethodCallback",
    "emitOnCustomerAdapterSetSelectedPaymentOptionCallback" to
      "onCustomerAdapterSetSelectedPaymentOptionCallback",
    "emitOnCustomerAdapterFetchSelectedPaymentOptionCallback" to
      "onCustomerAdapterFetchSelectedPaymentOptionCallback",
    "emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback" to
      "onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback",
    "emitOnCustomerSessionProviderSetupIntentClientSecret" to
      "onCustomerSessionProviderSetupIntentClientSecret",
    "emitOnCustomerSessionProviderCustomerSessionClientSecret" to
      "onCustomerSessionProviderCustomerSessionClientSecret",
  )

internal fun recordingPaymentsModule(
  context: BridgeReactContext,
  typedEvents: MutableList<String>,
  generatedEvents: Map<String, String> = generatedCustomerEvents,
): StripePaymentsModule =
  mock(
    StripePaymentsModule::class.java,
    withSettings()
      .spiedInstance(StripePaymentsModule(context))
      .defaultAnswer { invocation ->
        val eventName = generatedEvents[invocation.method.name]
        if (eventName != null) {
          typedEvents.add(eventName)
          null
        } else {
          invocation.callRealMethod()
        }
      },
  )
