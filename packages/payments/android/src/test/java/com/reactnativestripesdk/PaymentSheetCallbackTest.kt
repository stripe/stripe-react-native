package com.reactnativestripesdk

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.os.Bundle
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.stripe.android.PaymentConfiguration
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.core.reactnative.UnregisterSignal
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.PaymentOptionResult
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.PaymentSheetResultCallback
import com.stripe.android.paymentsheet.model.PaymentOption
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.verify
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(ReactNativeSdkInternal::class)
class PaymentSheetCallbackTest {
  @Test
  fun flowControllerRebuildsWhenCallbackChanges() =
    runTest {
      val settings = withSettings().defaultAnswer(RETURNS_SELF)
      mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
        Mockito.`when`(builder.build(any(FragmentActivity::class.java)))
          .thenReturn(mock(PaymentSheet.FlowController::class.java))
      }.use { builders ->
        runScenario { manager ->
          val loads = mutableListOf<FakePromise>()
          callbackSequence.forEachIndexed { index, kind ->
            manager.configure(arguments(kind), FakePromise().also { loads.add(it) })
            assertThat(builders.constructed()).hasSize(index + 1)
            assertCallback(builders.constructed().last(), kind)

            // Reusing the same callback type must preserve the existing controller.
            manager.configure(arguments(kind), FakePromise().also { loads.add(it) })
            assertThat(builders.constructed()).hasSize(index + 1)
          }
          // No load has finished, so they all still wait for the newest one.
          loads.forEach { it.ensureAllEventsConsumed() }
        }
      }
    }

  @Test
  fun optionsTimeoutWithASelectedOptionDoesNotFailTheNextConfirm() =
    runOptionsScenario {
      runOutTimeout()
      returnSelectedOption()

      assertThat(confirm(mock(PaymentSheetResult.Completed::class.java))).isNull()
    }

  @Test
  fun optionsTimeoutWithASelectedOptionDoesNotChangeACanceledConfirm() =
    runOptionsScenario {
      runOutTimeout()
      returnSelectedOption()

      assertThat(confirm(mock(PaymentSheetResult.Canceled::class.java))).isEqualTo("Canceled")
    }

  @Test
  fun timeoutAfterTheOptionsSheetAnsweredDoesNotChangeTheNextConfirm() =
    runOptionsScenario {
      returnSelectedOption()
      sheet.finish()
      runOutTimeout()

      assertThat(confirm(mock(PaymentSheetResult.Canceled::class.java))).isEqualTo("Canceled")
    }

  @Test
  fun optionsTimeoutWithoutASelectedOptionReturnsTimeout() =
    runOptionsScenario {
      runOutTimeout()
      assertThat(sheet.isFinishing).isTrue()
      optionCallback.onPaymentOptionResult(paymentOptionResult(null))

      assertThat(presentPromise.awaitErrorCode()).isEqualTo("Timeout")
    }

  @Test
  fun paymentSheetTimeoutWhileClosingKeepsACompletedPayment() =
    runPaymentSheetScenario {
      runOutTimeout()
      resultCallback.onPaymentSheetResult(mock(PaymentSheetResult.Completed::class.java))
      assertThat(presentPromise.awaitErrorCode()).isNull()

      // The timeout must not change the next result either.
      manager.present(presentPromise)
      shadowOf(Looper.getMainLooper()).idle()
      resultCallback.onPaymentSheetResult(mock(PaymentSheetResult.Canceled::class.java))
      assertThat(presentPromise.awaitErrorCode()).isEqualTo("Canceled")
    }

  @Test
  fun paymentSheetTimeoutWhileOpenReturnsTimeout() =
    runPaymentSheetScenario {
      runOutTimeout()
      assertThat(sheet.isFinishing).isTrue()
      // The SDK reports a sheet that was closed without a result as failed.
      val noResult = mock(PaymentSheetResult.Failed::class.java)
      Mockito.`when`(noResult.error).thenReturn(IllegalArgumentException("No result"))
      resultCallback.onPaymentSheetResult(noResult)

      assertThat(presentPromise.awaitErrorCode()).isEqualTo("Timeout")
    }

  private fun runOptionsScenario(block: suspend TimeoutScenario.() -> Unit) =
    runTest {
      runOptionsScenarioBody(block)
    }

  private suspend fun runOptionsScenarioBody(block: suspend TimeoutScenario.() -> Unit) {
    lateinit var resultCallback: PaymentSheetResultCallback
    lateinit var optionCallback: PaymentOptionResultCallback
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, construction ->
      resultCallback = construction.arguments()[0] as PaymentSheetResultCallback
      optionCallback = construction.arguments()[1] as PaymentOptionResultCallback
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      runScenario { manager ->
        val load = FakePromise()
        manager.configure(arguments(CallbackKind.None), load)
        callbacks.single().onConfigured(true, null)
        load.resolveCalls.awaitItem()
        load.ensureAllEventsConsumed()
        val sheet = openSheet(PAYMENT_OPTIONS_ACTIVITY)
        runTimeoutScenario(TimeoutScenario(manager, sheet, resultCallback, optionCallback), block)
      }
    }
  }

  private fun runPaymentSheetScenario(block: suspend TimeoutScenario.() -> Unit) =
    runTest {
      runPaymentSheetScenarioBody(block)
    }

  private suspend fun runPaymentSheetScenarioBody(block: suspend TimeoutScenario.() -> Unit) {
    lateinit var resultCallback: PaymentSheetResultCallback
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.Builder::class.java, settings) { builder, construction ->
      resultCallback = construction.arguments()[0] as PaymentSheetResultCallback
      Mockito
        .`when`(
          builder.build(
            any(ComponentActivity::class.java),
            any(UnregisterSignal::class.java),
          ),
        ).thenReturn(mock(PaymentSheet::class.java))
    }.use {
      runScenario { manager ->
        val load = FakePromise()
        manager.configure(
          arguments(CallbackKind.None).apply { putBoolean("customFlow", false) },
          load,
        )
        load.resolveCalls.awaitItem()
        load.ensureAllEventsConsumed()
        val sheet = openSheet(PAYMENT_SHEET_ACTIVITY)
        runTimeoutScenario(TimeoutScenario(manager, sheet, resultCallback) { }, block)
      }
    }
  }

  // Not created, because the real sheets finish themselves in onCreate without the SDK's launch arguments.
  private fun openSheet(className: String): Activity =
    Robolectric.buildActivity(Class.forName(className).asSubclass(Activity::class.java)).get()

  private suspend fun runTimeoutScenario(
    scenario: TimeoutScenario,
    block: suspend TimeoutScenario.() -> Unit,
  ) {
    scenario.manager.presentWithTimeout(TIMEOUT_MS, scenario.presentPromise)
    shadowOf(Looper.getMainLooper()).idle()
    val application = RuntimeEnvironment.getApplication()
    val sheet = ClassParameter.from(Activity::class.java, scenario.sheet)
    ReflectionHelpers.callInstanceMethod<Unit>(
      application,
      "dispatchActivityCreated",
      sheet,
      ClassParameter.from(Bundle::class.java, null),
    )
    try {
      scenario.block()
    } finally {
      ReflectionHelpers.callInstanceMethod<Unit>(application, "dispatchActivityDestroyed", sheet)
    }
    scenario.presentPromise.ensureAllEventsConsumed()
  }

  private inner class TimeoutScenario(
    val manager: PaymentSheetManager,
    val sheet: Activity,
    val resultCallback: PaymentSheetResultCallback,
    val optionCallback: PaymentOptionResultCallback,
  ) {
    val presentPromise = FakePromise()

    fun runOutTimeout() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(TIMEOUT_MS))

    suspend fun returnSelectedOption() {
      optionCallback.onPaymentOptionResult(paymentOptionResult(selectedPaymentOption()))
      shadowOf(Looper.getMainLooper()).idle()
      val result = presentPromise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.hasKey("error")).isFalse()
      assertThat(result.getMap("paymentOption")?.getString("label")).isEqualTo("Visa 4242")
    }

    suspend fun confirm(result: PaymentSheetResult): String? {
      val promise = FakePromise()
      manager.confirmPayment(promise)
      resultCallback.onPaymentSheetResult(result)
      shadowOf(Looper.getMainLooper()).idle()
      return promise.awaitErrorCode().also { promise.ensureAllEventsConsumed() }
    }
  }

  private suspend fun FakePromise.awaitErrorCode(): String? =
    (resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("code")

  private fun paymentOptionResult(option: PaymentOption?): PaymentOptionResult =
    mock(PaymentOptionResult::class.java).also {
      Mockito.`when`(it.paymentOption).thenReturn(option)
      Mockito.`when`(it.didCancel).thenReturn(option == null)
    }

  private fun selectedPaymentOption(): PaymentOption {
    val icon =
      BitmapDrawable(
        RuntimeEnvironment.getApplication().resources,
        Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
      )
    return mock(PaymentOption::class.java).also {
      Mockito.`when`(it.label).thenReturn("Visa 4242")
      Mockito.`when`(it.icon()).thenReturn(icon)
    }
  }

  private fun recordingFlowController(
    callbacks: MutableList<PaymentSheet.FlowController.ConfigCallback>,
  ): PaymentSheet.FlowController {
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { invocation ->
      callbacks.add(invocation.getArgument(2))
      null
    }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    return controller
  }

  private fun assertCallback(builder: PaymentSheet.FlowController.Builder, kind: CallbackKind) {
    verify(builder, Mockito.times(if (kind == CallbackKind.IntentCreation) 1 else 0))
      .createIntentCallback(any(CreateIntentCallback::class.java))
    verify(builder, Mockito.times(if (kind == CallbackKind.ConfirmationToken) 1 else 0))
      .createIntentCallback(any(CreateIntentWithConfirmationTokenCallback::class.java))
  }

  private suspend fun runScenario(block: suspend (PaymentSheetManager) -> Unit) {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    PaymentConfiguration.init(context, "pk_test_payment_sheet_callback")
    val manager = PaymentSheetManager(context, JavaOnlyMap(), FakePromise())
    try {
      block(manager)
    } finally {
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      activityController.pause().stop().destroy()
    }
  }

  private fun arguments(kind: CallbackKind): JavaOnlyMap =
    JavaOnlyMap.of(
      "merchantDisplayName", "Callback switching test",
      "customFlow", true,
    ).apply {
      if (kind == CallbackKind.None) {
        putString("paymentIntentClientSecret", "pi_test_secret_test")
      } else {
        putMap(
          "intentConfiguration",
          JavaOnlyMap.of("mode", JavaOnlyMap.of("type", "payment", "amount", 1000, "currencyCode", "usd")).apply {
            val handler =
              if (kind == CallbackKind.ConfirmationToken) {
                "confirmationTokenConfirmHandler"
              } else {
                "confirmHandler"
              }
            putBoolean(handler, true)
          },
        )
      }
    }

  private fun <T> any(type: Class<T>): T = Mockito.any(type)

  private enum class CallbackKind { None, IntentCreation, ConfirmationToken }

  private val callbackSequence = listOf(
    CallbackKind.ConfirmationToken,
    CallbackKind.None,
    CallbackKind.IntentCreation,
    CallbackKind.ConfirmationToken,
    CallbackKind.IntentCreation,
    CallbackKind.None,
    CallbackKind.ConfirmationToken,
  )

  private companion object {
    const val PAYMENT_OPTIONS_ACTIVITY = "com.stripe.android.paymentsheet.PaymentOptionsActivity"
    const val PAYMENT_SHEET_ACTIVITY = "com.stripe.android.paymentsheet.PaymentSheetActivity"
    const val TIMEOUT_MS = 5_000L
  }
}
