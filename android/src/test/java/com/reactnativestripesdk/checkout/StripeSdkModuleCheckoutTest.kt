package com.reactnativestripesdk.checkout

import android.app.Activity
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.lifecycle.SavedStateHandle
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.EventEmitterCompat
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.ReactContextRule
import com.reactnativestripesdk.StripeSdkModule
import com.stripe.android.PaymentConfiguration
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutElementsPresenter
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.elements.PaymentElement
import com.stripe.android.paymentsheet.R
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.eq
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.isNull
import org.mockito.Mockito.mock
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripeSdkModuleCheckoutTest {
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
    val module = StripeSdkModule(contextRule.context)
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
    val module = StripeSdkModule(context)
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
    val module = StripeSdkModule(context)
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
  fun `sheet cancellation after host recreation releases checkout for mutations`() = runBlocking {
    val context = contextRule.context
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(activity.get())
    // Use a real test session; never confirm a payment or collect a card.
    val backend = "https://stripe-mobile-example-ci-backends.vercelapp.stripe.dev/playground"
    val key = JSONObject(URL("$backend/publishable_key?merchant=us_tax").readText()).getString("publishable_key")
    check(key.startsWith("pk_test_"))
    PaymentConfiguration.init(context, key)
    val connection = URL("$backend/create_checkout_session").openConnection() as HttpURLConnection
    connection.requestMethod = "POST"
    connection.setRequestProperty("Content-Type", "application/json")
    connection.doOutput = true
    connection.outputStream.bufferedWriter().use {
      it.write(
        """{"merchant":"us_tax","stripe_version":"2026-08-26.preview","request_params":{
          "ui_mode":"mobile_elements","currency":"usd","allowed_payment_method_types":["card"],
          "items":[{"type":"one_time_price","one_time_price":{"items":[{"quantity":1,
          "price_data":{"currency":"usd","unit_amount":1500,"product_data":{"name":"Test shirt"}}}]}}]}}""",
      )
    }
    val secret = connection.inputStream.bufferedReader().use { JSONObject(it.readText()).getString("client_secret") }
    val controller = CheckoutElementsController.Builder(activity.get().application, SavedStateHandle()).build()
    val config = CheckoutElementsController.Configuration().paymentElement(PaymentElement.Configuration())
    val main = shadowOf(Looper.getMainLooper())
    // Drain the paused Android main queue while the real SDK does its network work.
    suspend fun <T> awaitSdk(block: suspend () -> T): T {
      val operation = async(Dispatchers.Main.immediate) { block() }
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(35)
      while (!operation.isCompleted && System.nanoTime() < deadline) {
        main.idleFor(10, TimeUnit.MILLISECONDS)
        kotlinx.coroutines.yield()
      }
      check(operation.isCompleted) { "SDK operation did not finish" }
      return operation.await()
    }
    val module = StripeSdkModule(context)
    val instance = NativeCheckoutControllerInstance(
      controller, mock(EventEmitterCompat::class.java), CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
      JavaOnlyMap(), context, isPaymentElementConfigured = true,
    )
    module.checkoutControllers["sheet"] = instance
    try {
      val configured = awaitSdk { controller.configure(secret, config) }
      check(configured is CheckoutElementsController.OperationResult.Succeeded) { "Configuration failed" }
      instance.start("sheet")
      fun cancelSheet(recreateHost: Boolean) {
        val presented = mock(Promise::class.java)
        module.presentCheckoutPaymentElement("sheet", presented)
        main.idle()
        verify(presented).resolve(null)
        val sheet = checkNotNull(shadowOf(activity.get()).nextStartedActivityForResult)
        check(sheet.intent.component?.className?.endsWith("EmbeddedSheetActivity") == true)
        context.onHostPause()
        if (recreateHost) activity.recreate()
        // Send the same cancellation through the active host's actual result registry.
        val current = activity.get()
        check(current.activityResultRegistry.dispatchResult(sheet.requestCode, Activity.RESULT_CANCELED, null))
        context.onHostResume(current)
        main.idle()
      }
      suspend fun clearSelection(): String? {
        val failure = CompletableDeferred<String?>()
        val promise = object : Promise by FakePromise() {
          override fun resolve(value: Any?) {
            failure.complete(null)
          }

          override fun reject(code: String?, message: String?, throwable: Throwable?, userInfo: WritableMap?) {
            failure.complete(message ?: code ?: "Rejected")
          }
        }
        module.clearCheckoutPaymentOption("sheet", promise)
        return awaitSdk { failure.await() }
      }
      cancelSheet(recreateHost = false)
      assertEquals(null, clearSelection())
      cancelSheet(recreateHost = true)
      val afterDismissal = clearSelection()
      // Rebinding explicitly provides a control for the buffered activity result.
      instance.paymentElement(activity.get())
      main.idle()
      assertEquals(null, clearSelection())
      assertEquals(null, afterDismissal)
    } finally {
      instance.destroy()
      activity.pause().stop().destroy()
    }
  }

  @Test
  fun `creation queued before invalidation cannot register afterward`() {
    val module = StripeSdkModule(contextRule.context)
    val promise = mock(Promise::class.java)
    val caller = Thread {
      module.createCheckout(JavaOnlyMap.of("clientSecret", "cs_test_secret_123"), "controller", promise)
    }
    caller.start()
    caller.join(2_000)
    assertFalse("Native call should enqueue work without blocking", caller.isAlive)
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()

    promise.verifyGenericRejection("Failed", "Stripe SDK was invalidated.")
    assertEquals(0, module.checkoutControllers.size)
  }
}
