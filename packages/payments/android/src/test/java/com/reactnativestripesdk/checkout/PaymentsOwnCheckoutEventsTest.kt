package com.reactnativestripesdk.checkout

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EventEmitterCompat
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.recordingPaymentsModule
import com.stripe.android.Stripe
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.elements.PaymentElement
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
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
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.`when`
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

@OptIn(ExperimentalCoroutinesApi::class, CheckoutSessionPreview::class)
@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class PaymentsOwnCheckoutEventsTest {
  @Test
  fun typedCheckoutEventsStayOffTheOldEmitter() = checkoutTest {
    val fixture = Fixture(usesTypedEvents = true)
    fixture.instance.start("typed")
    runCurrent()
    assertEquals(listOf("checkoutControllerDidUpdate"), fixture.typedEvents)
    assertFalse(fixture.oldEvents.contains("checkoutControllerDidUpdate"))
    fixture.instance.emitServerUpdateRequested("typed", "op-1")
    assertTrue(fixture.typedEvents.contains("checkoutServerUpdateRequested"))
    assertFalse(fixture.oldEvents.contains("checkoutServerUpdateRequested"))
    fixture.instance.onConfirmationResult(NativeCheckoutFixtures.canceledResult())
    runCurrent()
    assertTrue(fixture.typedEvents.contains("checkoutExpressCheckoutDidComplete"))
    assertFalse(fixture.oldEvents.contains("checkoutExpressCheckoutDidComplete"))
    fixture.close()
  }

  @Test
  fun oldCheckoutEventsReachTheOldEmitter() = checkoutTest {
    val fixture = Fixture(usesTypedEvents = false)
    fixture.instance.start("old")
    runCurrent()
    assertTrue(fixture.oldEvents.contains("checkoutControllerDidUpdate"))
    assertTrue(fixture.typedEvents.isEmpty())
    fixture.instance.emitServerUpdateRequested("old", "op-1")
    assertTrue(fixture.oldEvents.contains("checkoutServerUpdateRequested"))
    fixture.instance.onConfirmationResult(NativeCheckoutFixtures.canceledResult())
    runCurrent()
    assertTrue(fixture.oldEvents.contains("checkoutExpressCheckoutDidComplete"))
    assertTrue(fixture.typedEvents.isEmpty())
    fixture.close()
  }

  @Test
  fun checkoutRoutingFollowsEachCreateWhenPackagesAlternate() = checkoutTest {
    val typed = Fixture(usesTypedEvents = true)
    typed.instance.start("payments")
    runCurrent()
    assertTrue(typed.typedEvents.contains("checkoutControllerDidUpdate"))
    assertFalse(typed.oldEvents.contains("checkoutControllerDidUpdate"))
    typed.close()

    val old = Fixture(usesTypedEvents = false)
    old.instance.start("old")
    runCurrent()
    assertTrue(old.oldEvents.contains("checkoutControllerDidUpdate"))
    assertTrue(old.typedEvents.isEmpty())
    old.close()
  }

  @Test
  fun createCheckoutPassesTypedEventsThroughTheModule() = checkoutTest {
    assertCreateCheckoutRouting(usesTypedEvents = true)
  }

  @Test
  fun createCheckoutWithoutTypedEventsKeepsTheOldEmitter() = checkoutTest {
    assertCreateCheckoutRouting(usesTypedEvents = false)
  }

  private suspend fun TestScope.assertCreateCheckoutRouting(usesTypedEvents: Boolean) {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_checkout_installed"),
      "pk_test_checkout_installed",
      null,
    )
    val fixture = Fixture(usesTypedEvents = usesTypedEvents, startInstance = false)
    try {
      fixture.module.bindInstalledClient()
      val controller =
        mock(CheckoutElementsController::class.java) { invocation ->
          when {
            invocation.method.name.startsWith("configure") ->
              CheckoutElementsController.OperationResult.Succeeded::class.java
                .getDeclaredConstructor()
                .apply { isAccessible = true }
                .newInstance()
            invocation.method.name == "getSession" -> MutableStateFlow(checkoutSession())
            invocation.method.name == "isUpdating" -> MutableStateFlow(false)
            else -> org.mockito.Mockito.RETURNS_DEFAULTS.answer(invocation)
          }
        }
      val promise = FakePromise()
      lateinit var builderRef: CheckoutElementsController.Builder
      org.mockito.Mockito.mockConstruction(
        CheckoutElementsController.Builder::class.java,
        org.mockito.Mockito.withSettings().defaultAnswer(org.mockito.Mockito.RETURNS_SELF),
      ) { builder, _ ->
        builderRef = builder
        `when`(builder.build()).thenReturn(controller)
      }.use {
        fixture.module.createCheckout(
          JavaOnlyMap.of(
            "clientSecret",
            "cs_test_secret_123",
            "paymentElement",
            JavaOnlyMap.of("rowSelectionBehavior", JavaOnlyMap.of("type", "immediateAction")),
          ),
          "controller",
          JavaOnlyMap.of("publishableKey", "pk_test_checkout_installed"),
          usesTypedEvents,
          promise,
        )
        shadowOf(android.os.Looper.getMainLooper()).idle()
        runCurrent()
      }
      assertRoutedCheckoutUpdate(fixture, usesTypedEvents)
      assertSelectPaymentOption(fixture, builderRef, usesTypedEvents)
      fixture.module.checkoutControllers.remove("controller")?.destroy()
      fixture.module.invalidate()
    } finally {
      StripeClientHolder.clear()
    }
  }

  private fun assertRoutedCheckoutUpdate(
    fixture: Fixture,
    usesTypedEvents: Boolean,
  ) {
    if (usesTypedEvents) {
      assertTrue(fixture.typedEvents.contains("checkoutControllerDidUpdate"))
      assertFalse(fixture.oldEvents.contains("checkoutControllerDidUpdate"))
    } else {
      assertTrue(fixture.oldEvents.contains("checkoutControllerDidUpdate"))
      assertTrue(fixture.typedEvents.isEmpty())
    }
  }

  private fun assertSelectPaymentOption(
    fixture: Fixture,
    builder: CheckoutElementsController.Builder,
    usesTypedEvents: Boolean,
  ) {
    fixture.oldEvents.clear()
    fixture.typedEvents.clear()
    val behavior =
      mockingDetails(builder).invocations
        .first { it.method.name == "rowSelectionBehavior" }
        .arguments[0] as PaymentElement.RowSelectionBehavior
    invokeImmediateAction(behavior)
    if (usesTypedEvents) {
      assertFalse(fixture.oldEvents.contains("checkoutControllerDidSelectPaymentOption"))
      assertTrue(fixture.typedEvents.contains("checkoutControllerDidSelectPaymentOption"))
    } else {
      assertTrue(fixture.oldEvents.contains("checkoutControllerDidSelectPaymentOption"))
      assertFalse(fixture.typedEvents.contains("checkoutControllerDidSelectPaymentOption"))
    }
  }

  private fun checkoutTest(block: suspend TestScope.() -> Unit) =
    runTest {
      Dispatchers.setMain(StandardTestDispatcher(testScheduler))
      try {
        block()
      } finally {
        Dispatchers.resetMain()
      }
    }

  private class Fixture(
    usesTypedEvents: Boolean,
    startInstance: Boolean = true,
  ) {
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
    lateinit var instance: NativeCheckoutControllerInstance

    init {
      module = recordingPaymentsModule(context, typedEvents, generatedCheckoutEvents)
      if (startInstance) {
        val controller = mock(CheckoutElementsController::class.java)
        `when`(controller.session).thenReturn(MutableStateFlow(checkoutSession()))
        `when`(controller.isUpdating).thenReturn(MutableStateFlow(false))
        instance =
          NativeCheckoutControllerInstance(
            controller,
            EventEmitterCompat(context),
            CoroutineScope(
              SupervisorJob() + Dispatchers.Main.immediate +
                CoroutineExceptionHandler { _, _ -> },
            ),
            JavaOnlyMap.of("id", "cs_test"),
            context,
            isExpressCheckoutElementConfigured = true,
            usesTypedEvents = usesTypedEvents,
          )
      }
    }

    fun close() {
      if (::instance.isInitialized) {
        instance.destroy()
      }
    }
  }
}

private val generatedCheckoutEvents =
  mapOf(
    "emitCheckoutControllerDidUpdate" to "checkoutControllerDidUpdate",
    "emitCheckoutServerUpdateRequested" to "checkoutServerUpdateRequested",
    "emitCheckoutExpressCheckoutDidComplete" to "checkoutExpressCheckoutDidComplete",
    "emitCheckoutControllerDidSelectPaymentOption" to "checkoutControllerDidSelectPaymentOption",
  )

@OptIn(CheckoutSessionPreview::class)
@Suppress("UNCHECKED_CAST")
private fun invokeImmediateAction(rowSelectionBehavior: PaymentElement.RowSelectionBehavior) {
  val callback =
    rowSelectionBehavior.javaClass
      .getDeclaredMethod("getDidSelectPaymentOption")
      .apply { isAccessible = true }
      .invoke(rowSelectionBehavior) as () -> Unit
  callback()
}
