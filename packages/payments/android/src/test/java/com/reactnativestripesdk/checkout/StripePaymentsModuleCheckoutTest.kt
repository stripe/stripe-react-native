package com.reactnativestripesdk.checkout

import android.os.Looper
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.MutableState
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EventEmitterCompat
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.ReactContextRule
import com.reactnativestripesdk.StripeAbstractComposeView
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.bridgecontracts.ModuleReactContext
import com.reactnativestripesdk.setHolderFields
import com.reactnativestripesdk.withInstalledClient
import com.stripe.android.Stripe
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutElementsPresenter
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.elements.CurrencySelectorElement
import com.stripe.android.elements.ExpressCheckoutElement
import com.stripe.android.elements.PaymentElement
import com.stripe.android.paymentsheet.R
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.clearInvocations
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.eq
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.isNull
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.`when`
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripePaymentsModuleCheckoutTest {
  @get:Rule
  internal val contextRule = ReactContextRule()

  /** Verifies a bridge precondition rejection, which carries the generic customer-facing message. */
  private fun Promise.verifyGenericRejection(code: String, message: String) {
    val userInfo = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(this).reject(eq(code), eq(message), isNull<Throwable>(), userInfo.capture())
    assertEquals(
      contextRule.context.getString(R.string.stripe_something_went_wrong),
      userInfo.value.getString("localizedMessage"),
    )
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `checkout mutations forward null addresses and preserve native operation outcomes`() = runBlocking {
    val module = StripePaymentsModule(contextRule.context)
    val controller = mock(CheckoutElementsController::class.java)
    `when`(controller.session).thenReturn(MutableStateFlow(checkoutSession()))
    `when`(controller.isUpdating).thenReturn(MutableStateFlow(false))
    `when`(controller.updateShippingAddress("Jenny", null)).thenReturn(NativeCheckoutFixtures.succeededOperation())
    val controllerId = "controller"
    val instance = NativeCheckoutControllerInstance(
      controller,
      mock(EventEmitterCompat::class.java),
      CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
      JavaOnlyMap(),
      contextRule.context,
    )
    module.checkoutControllers[controllerId] = instance

    try {
      val promise = mock(Promise::class.java)
      module.updateCheckoutShippingAddress(
        controllerId,
        JavaOnlyMap.of("name", "Jenny", "address", null),
        promise,
      )
      shadowOf(Looper.getMainLooper()).idle()

      verify(controller).updateShippingAddress("Jenny", null)
      verify(promise).resolve(null)

      for ((error, code, displayMessage) in listOf(
        Triple(IllegalStateException("Operation failed"), "Failed", "This promotion code is invalid."),
        Triple(CancellationException("Operation canceled"), "Canceled", "Checkout was canceled."),
      )) {
        `when`(controller.updateEmail(null))
          .thenReturn(NativeCheckoutFixtures.failedOperation(error, displayMessage))
        val failedPromise = FakePromise()
        module.updateCheckoutEmail(controllerId, null, failedPromise)
        shadowOf(Looper.getMainLooper()).idle()

        val rejection = failedPromise.rejectCalls.awaitItem()
        assertEquals(code, rejection.code)
        assertEquals(error.message, rejection.message)
        assertSame(error, rejection.throwable)
        // JS displays native Checkout's message (always non-null as of Stripe Android SDK 24.0.0).
        assertEquals(displayMessage, rejection.userInfo?.getString("localizedMessage"))
      }
    } finally {
      instance.destroy()
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `sheet requests resolve after native invocation and reuse the payment element`() {
    val context = contextRule.context
    val module = StripePaymentsModule(context)
    val controller = mock(CheckoutElementsController::class.java)
    val presenter = mock(CheckoutElementsPresenter::class.java)
    val element = mock(PaymentElement::class.java)
    val session = checkoutSession()
    `when`(controller.session).thenReturn(MutableStateFlow(session))
    val instance = NativeCheckoutControllerInstance(
      controller,
      mock(EventEmitterCompat::class.java),
      CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
      JavaOnlyMap(),
      context,
      isPaymentElementConfigured = true,
    )
    val controllerId = "controller"
    module.checkoutControllers[controllerId] = instance
    val missingActivity = mock(Promise::class.java)
    module.presentCheckoutPaymentElement(controllerId, missingActivity)
    shadowOf(Looper.getMainLooper()).idle()
    missingActivity.verifyGenericRejection("Failed", "Checkout requires a resumed activity to present Payment Element.")

    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    try {
      context.onHostResume(activity.get())
      `when`(controller.createPresenter(activity.get())).thenReturn(presenter)
      `when`(presenter.paymentElement()).thenReturn(element)
      val promise = mock(Promise::class.java)
      val order = inOrder(element, promise)
      repeat(2) {
        module.presentCheckoutPaymentElement(controllerId, promise)
        shadowOf(Looper.getMainLooper()).idle()
        order.verify(element).present()
        order.verify(promise).resolve(null)
      }
      verify(controller, times(1)).createPresenter(activity.get())
      module.checkoutControllers.remove(controllerId)?.destroy()
      val staleRequest = mock(Promise::class.java)
      module.presentCheckoutPaymentElement(controllerId, staleRequest)
      shadowOf(Looper.getMainLooper()).idle()
      staleRequest.verifyGenericRejection("Failed", "Checkout controller `$controllerId` does not exist.")
      verify(element, times(2)).present()
    } finally {
      module.checkoutControllers.remove(controllerId)?.destroy()
      activity.pause().stop().destroy()
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `confirmation invokes native and resolves from the controller callback`() {
    val context = contextRule.context
    val module = StripePaymentsModule(context)
    val controller = mock(CheckoutElementsController::class.java)
    val presenter = mock(CheckoutElementsPresenter::class.java)
    val session = checkoutSession(status = NativeCheckoutFixtures.completeStatus())
    `when`(controller.session).thenReturn(MutableStateFlow(session))
    `when`(controller.isUpdating).thenReturn(MutableStateFlow(false))
    val instance = NativeCheckoutControllerInstance(
      controller,
      mock(EventEmitterCompat::class.java),
      CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
      JavaOnlyMap(),
      context,
    )
    module.checkoutControllers["controller"] = instance
    val missingActivity = mock(Promise::class.java)
    module.confirmCheckout("controller", missingActivity)
    shadowOf(Looper.getMainLooper()).idle()
    missingActivity.verifyGenericRejection("Failed", "Checkout requires a resumed activity to confirm.")
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    try {
      context.onHostResume(activity.get())
      `when`(controller.createPresenter(activity.get())).thenReturn(presenter)
      doAnswer {
        instance.onConfirmationResult(NativeCheckoutFixtures.completedResult())
        null
      }.`when`(presenter).confirm()
      val promise = mock(Promise::class.java)
      module.confirmCheckout("controller", promise)
      shadowOf(Looper.getMainLooper()).idle()
      verify(presenter).confirm()
      val result = ArgumentCaptor.forClass(Any::class.java)
      verify(promise).resolve(result.capture())
      assertEquals("completed", (result.value as ReadableMap).getString("status"))
      assertEquals("paid", (result.value as ReadableMap).getString("paymentStatus"))
      module.checkoutControllers.remove("controller")?.destroy()
      val missingController = mock(Promise::class.java)
      module.confirmCheckout("controller", missingController)
      shadowOf(Looper.getMainLooper()).idle()
      missingController.verifyGenericRejection("Failed", "Checkout controller `controller` does not exist.")
    } finally {
      module.checkoutControllers.remove("controller")?.destroy()
      activity.pause().stop().destroy()
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `present and confirm reject a controller created with a client after another client is installed`() {
    val context = contextRule.context
    val module = StripePaymentsModule(context)
    val controller = mock(CheckoutElementsController::class.java)
    val presenter = mock(CheckoutElementsPresenter::class.java)
    val element = mock(PaymentElement::class.java)
    `when`(controller.session).thenReturn(MutableStateFlow(checkoutSession()))
    val key = "pk_test_checkout_created"
    withInstalledClient(key) {
      val instance = NativeCheckoutControllerInstance(
        controller,
        mock(EventEmitterCompat::class.java),
        CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
        JavaOnlyMap(),
        context,
        isPaymentElementConfigured = true,
        isShippingAddressElementConfigured = true,
        callClient = CallClient(key, null),
      )
      module.checkoutControllers["controller"] = instance
      val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
      try {
        context.onHostResume(activity.get())
        `when`(controller.createPresenter(activity.get())).thenReturn(presenter)
        `when`(presenter.paymentElement()).thenReturn(element)
        withInstalledClient("pk_test_checkout_later") {
          for (call in listOf<(Promise) -> Unit>(
            { module.presentCheckoutPaymentElement("controller", it) },
            { module.presentCheckoutShippingAddressElement("controller", it) },
            { module.confirmCheckout("controller", it) },
          )) {
            val promise = FakePromise()
            call(promise)
            shadowOf(Looper.getMainLooper()).idle()
            val rejection = promise.rejectCalls.takeItem()
            assertEquals("Failed", rejection.code)
            assertEquals(
              "Checkout on Android can only use the installed Stripe client. " +
                "This call's client is pk_test_…ated (stripeAccountId: none). " +
                "The installed client is pk_test_…ater (stripeAccountId: none). " +
                "Use the root StripeClientProvider client for this call.",
              rejection.message,
            )
            assertEquals("client_mismatch", rejection.userInfo?.getString("stripeErrorCode"))
          }
        }
        verify(controller, never()).createPresenter(activity.get())

        val promise = mock(Promise::class.java)
        module.presentCheckoutPaymentElement("controller", promise)
        shadowOf(Looper.getMainLooper()).idle()
        verify(element).present()
        verify(promise).resolve(null)
      } finally {
        module.checkoutControllers.remove("controller")?.destroy()
        activity.pause().stop().destroy()
      }
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `mutations reject a controller created with a client after another client is installed`() = runBlocking {
    val module = StripePaymentsModule(contextRule.context)
    val controller = mock(CheckoutElementsController::class.java)
    `when`(controller.session).thenReturn(MutableStateFlow(checkoutSession()))
    `when`(controller.isUpdating).thenReturn(MutableStateFlow(false))
    `when`(controller.applyPromotionCode("SAVE10")).thenReturn(NativeCheckoutFixtures.succeededOperation())
    val key = "pk_test_checkout_created"
    withInstalledClient(key) {
      val instance = NativeCheckoutControllerInstance(
        controller,
        mock(EventEmitterCompat::class.java),
        CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
        JavaOnlyMap(),
        contextRule.context,
        callClient = CallClient(key, null),
      )
      module.checkoutControllers["controller"] = instance
      try {
        withInstalledClient("pk_test_checkout_later") {
          for (call in listOf<(Promise) -> Unit>(
            { module.applyCheckoutPromotionCode("controller", "SAVE10", it) },
            { module.runCheckoutServerUpdate("controller", "operation", it) },
          )) {
            val promise = FakePromise()
            call(promise)
            shadowOf(Looper.getMainLooper()).idle()
            val rejection = promise.rejectCalls.awaitItem()
            assertEquals("Failed", rejection.code)
            assertEquals("client_mismatch", rejection.userInfo?.getString("stripeErrorCode"))
            assertTrue(rejection.message!!.startsWith("Checkout on Android can only use the installed Stripe client."))
          }
          assertEquals(
            emptyList<String>(),
            mockingDetails(controller).invocations.map { it.method.name }
              .filter { it == "applyPromotionCode" || it == "runServerUpdate" },
          )
        }

        val promise = mock(Promise::class.java)
        module.applyCheckoutPromotionCode("controller", "SAVE10", promise)
        shadowOf(Looper.getMainLooper()).idle()
        verify(controller).applyPromotionCode("SAVE10")
        verify(promise).resolve(null)
      } finally {
        module.checkoutControllers.remove("controller")?.destroy()
      }
    }
  }

  @Test
  fun `creation queued before invalidation cannot register afterward`() {
    val module = StripePaymentsModule(contextRule.context)
    val promise = mock(Promise::class.java)
    val caller = Thread {
      module.createCheckout(JavaOnlyMap.of("clientSecret", "cs_test_secret_123"), "controller", null, promise)
    }
    caller.start()
    caller.join(2_000)
    assertFalse("Native call should enqueue work without blocking", caller.isAlive)
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()

    promise.verifyGenericRejection("Failed", "Stripe SDK was invalidated.")
    assertEquals(0, module.checkoutControllers.size)
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `creation builds a controller only for the installed client`() {
    fun create(client: ReadableMap?): Pair<FakePromise, Int> {
      val module = StripePaymentsModule(contextRule.context)
      val promise = FakePromise()
      try {
        mockConstruction(CheckoutElementsController.Builder::class.java, withSettings().defaultAnswer(RETURNS_SELF))
          .use { construction ->
            module.createCheckout(JavaOnlyMap.of("clientSecret", "cs_test_secret_123"), "controller", client, promise)
            shadowOf(Looper.getMainLooper()).idle()
            return promise to construction.constructed().size
          }
      } finally {
        module.invalidate()
      }
    }

    val key = "pk_test_checkout_process"
    withInstalledClient(key, "acct_process") {
      assertEquals(1, create(null).second)
      assertEquals(1, create(JavaOnlyMap.of("publishableKey", key, "stripeAccountId", "acct_process")).second)

      val (mismatch, mismatchBuilders) = create(JavaOnlyMap.of("publishableKey", key))
      assertEquals(0, mismatchBuilders)
      val rejection = mismatch.rejectCalls.takeItem()
      assertEquals("Failed", rejection.code)
      assertEquals(
        "Checkout on Android can only use the installed Stripe client. " +
          "This call's client is pk_test_…cess (stripeAccountId: none). " +
          "The installed client is pk_test_…cess (stripeAccountId: acct_process). " +
          "Use the root StripeClientProvider client for this call.",
        rejection.message,
      )
      assertEquals("client_mismatch", rejection.userInfo?.getString("stripeErrorCode"))
      assertEquals(
        contextRule.context.getString(R.string.stripe_something_went_wrong),
        rejection.userInfo?.getString("localizedMessage"),
      )

      ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
      val (notInitialized, notInitializedBuilders) = create(null)
      assertEquals(0, notInitializedBuilders)
      val notInitializedRejection = notInitialized.rejectCalls.takeItem()
      assertEquals("Failed", notInitializedRejection.code)
      assertTrue(notInitializedRejection.message!!.startsWith("Stripe has not been initialized."))
      assertFalse(notInitializedRejection.userInfo!!.hasKey("stripeErrorCode"))
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `creation keeps the passed client on the registered controller`() {
    val controller =
      mock(CheckoutElementsController::class.java) { invocation ->
        when {
          invocation.method.name.startsWith("configure") -> NativeCheckoutFixtures.succeededOperation()
          invocation.method.name == "getSession" -> MutableStateFlow(checkoutSession())
          invocation.method.name == "isUpdating" -> MutableStateFlow(false)
          else -> RETURNS_DEFAULTS.answer(invocation)
        }
      }
    val key = "pk_test_checkout_process"
    withInstalledClient(key, "acct_process") {
      for ((client, expected) in listOf(
        null to null,
        JavaOnlyMap.of("publishableKey", key, "stripeAccountId", "acct_process") to CallClient(key, "acct_process"),
      )) {
        val module = StripePaymentsModule(contextRule.context)
        try {
          val promise = FakePromise()
          mockConstruction(
            CheckoutElementsController.Builder::class.java,
            withSettings().defaultAnswer(RETURNS_SELF),
          ) { builder, _ ->
            `when`(builder.build()).thenReturn(controller)
          }.use {
            module.createCheckout(JavaOnlyMap.of("clientSecret", "cs_test_secret_123"), "controller", client, promise)
            shadowOf(Looper.getMainLooper()).idle()
          }
          promise.resolveCalls.takeItem()
          assertEquals(expected, module.checkoutControllers.getValue("controller").callClient)
        } finally {
          module.invalidate()
        }
      }
    }
  }

  @OptIn(CheckoutSessionPreview::class)
  @Test
  fun `inline elements of a controller created with a client do not reach a later-installed client`() {
    val context = ModuleReactContext()
    val module = StripePaymentsModule(context).also { context.module = it }
    val key = "pk_test_checkout_created"
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(activity.get())
    fun controllerFor(callClient: CallClient?): Pair<CheckoutElementsController, CheckoutElementsPresenter> {
      val controller = mock(CheckoutElementsController::class.java)
      val presenter = mock(CheckoutElementsPresenter::class.java)
      `when`(controller.session).thenReturn(MutableStateFlow(checkoutSession()))
      `when`(controller.createPresenter(activity.get())).thenReturn(presenter)
      `when`(presenter.currencySelectorElement()).thenReturn(mock(CurrencySelectorElement::class.java))
      `when`(presenter.expressCheckoutElement()).thenReturn(mock(ExpressCheckoutElement::class.java))
      module.checkoutControllers[if (callClient == null) "process" else "created"] = NativeCheckoutControllerInstance(
        controller,
        mock(EventEmitterCompat::class.java),
        CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
        JavaOnlyMap(),
        context,
        isShippingAddressElementConfigured = true,
        isExpressCheckoutElementConfigured = true,
        callClient = callClient,
      )
      return controller to presenter
    }
    fun mounted(view: StripeAbstractComposeView, controllerId: String): StripeAbstractComposeView {
      when (view) {
        is CheckoutCurrencySelectorElementView -> view.setControllerId(controllerId)
        is CheckoutExpressCheckoutElementView -> view.setControllerId(controllerId)
      }
      activity.get().addContentView(view, ViewGroup.LayoutParams(100, 100))
      shadowOf(Looper.getMainLooper()).idle()
      return view
    }
    fun element(view: StripeAbstractComposeView): Any? =
      ReflectionHelpers.getField<MutableState<*>>(view, "element\$delegate").value
    val themed = ThemedReactContext(context, activity.get(), null, -1)
    val savedStripe = StripeClientHolder.stripe
    try {
      withInstalledClient(key) {
        val (controller, presenter) = controllerFor(CallClient(key, null))
        val (_, processPresenter) = controllerFor(null)
        val createdSelector = mounted(CheckoutCurrencySelectorElementView(themed), "created")
        val processSelector = mounted(CheckoutCurrencySelectorElementView(themed), "process")
        assertSame(presenter.currencySelectorElement(), element(createdSelector))
        assertSame(processPresenter.currencySelectorElement(), element(processSelector))
        clearInvocations(controller, presenter)

        withInstalledClient("pk_test_checkout_later") {
          StripeClientHolder.install(context, mock(Stripe::class.java), "pk_test_checkout_later", null)
          shadowOf(Looper.getMainLooper()).idle()
          assertEquals(null, element(createdSelector))
          assertSame(processPresenter.currencySelectorElement(), element(processSelector))

          val laterExpress = mounted(CheckoutExpressCheckoutElementView(themed), "created")
          assertEquals(null, element(laterExpress))
          val promise = FakePromise()
          module.presentCheckoutShippingAddressElement("created", promise)
          shadowOf(Looper.getMainLooper()).idle()
          assertEquals("client_mismatch", promise.rejectCalls.takeItem().userInfo?.getString("stripeErrorCode"))
          verifyNoInteractions(controller, presenter)
        }
      }
    } finally {
      setHolderFields(stripe = savedStripe)
      module.invalidate()
      activity.pause().stop().destroy()
    }
  }
}
