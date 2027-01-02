package com.reactnativestripesdk

import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.stripe.android.PaymentConfiguration
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.paymentsheet.PaymentOptionResult
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.model.PaymentOption
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.MockedConstruction
import org.mockito.Mockito
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * After Flow Controller closes, loading the payment icon must not let a later present steal the first call's answer.
 */
@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(ReactNativeSdkInternal::class)
class FlowControllerPresentRaceTest {
  private val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
  private val context =
    BridgeReactContext(RuntimeEnvironment.getApplication()).also { it.onHostResume(activityController.get()) }

  @After
  fun tearDown() {
    context.onHostPause()
    context.onHostDestroy()
    context.destroy()
    activityController.pause().stop().destroy()
  }

  @Test
  fun flowControllerSecondPresentWhileTheFirstIconLoadsSettlesEachCallWithItsOwnResult() = runTest {
    PaymentConfiguration.init(context, "pk_test_flow_controller_race")
    val manager = PaymentSheetManager(context, JavaOnlyMap(), FakePromise())
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    lateinit var optionCallback: PaymentOptionResultCallback
    mockFlow(callbacks) { optionCallback = it }.use {
      val iconStarted = CountDownLatch(1)
      val releaseIcon = CountDownLatch(1)
      try {
        loadFlow(manager, callbacks)
        val first = present(manager)
        optionCallback.onPaymentOptionResult(optionResult(holdingIcon(iconStarted, releaseIcon, "Visa 1111")))
        assertThat(iconStarted.await(5, TimeUnit.SECONDS)).isTrue()

        activityController.resume()
        val second = present(manager)
        releaseIcon.countDown()
        assertLabel(first, "Visa 1111")
        second.resolveCalls.expectNoEvents()

        optionCallback.onPaymentOptionResult(optionResult(loadedIcon("Visa 4242")))
        shadowOf(Looper.getMainLooper()).idle()
        assertLabel(second, "Visa 4242")
      } finally {
        releaseIcon.countDown()
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
      }
    }
  }

  private fun mockFlow(
    callbacks: MutableList<PaymentSheet.FlowController.ConfigCallback>,
    onCallback: (PaymentOptionResultCallback) -> Unit,
  ): MockedConstruction<PaymentSheet.FlowController.Builder> {
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { invocation ->
      callbacks.add(invocation.getArgument(2))
      null
    }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    return mockConstruction(
      PaymentSheet.FlowController.Builder::class.java,
      withSettings().defaultAnswer(RETURNS_SELF),
    ) { builder, construction ->
      onCallback(construction.arguments()[1] as PaymentOptionResultCallback)
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }
  }

  private suspend fun loadFlow(
    manager: PaymentSheetManager,
    callbacks: List<PaymentSheet.FlowController.ConfigCallback>,
  ) {
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName",
        "Flow race",
        "customFlow",
        true,
        "paymentIntentClientSecret",
        "pi_test_secret_race",
      ),
      load,
    )
    callbacks.single().onConfigured(true, null)
    load.resolveCalls.awaitItem()
    load.ensureAllEventsConsumed()
  }

  private fun present(manager: PaymentSheetManager): FakePromise {
    val promise = FakePromise()
    manager.present(promise)
    shadowOf(Looper.getMainLooper()).idle()
    activityController.pause()
    return promise
  }

  private suspend fun assertLabel(
    promise: FakePromise,
    label: String,
  ) {
    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("paymentOption")?.getString("label")).isEqualTo(label)
    promise.ensureAllEventsConsumed()
  }

  private fun optionResult(option: PaymentOption): PaymentOptionResult =
    mock(PaymentOptionResult::class.java).also {
      Mockito.`when`(it.paymentOption).thenReturn(option)
      Mockito.`when`(it.didCancel).thenReturn(false)
    }

  private fun holdingIcon(
    started: CountDownLatch,
    release: CountDownLatch,
    label: String,
  ): PaymentOption {
    val option = mock(PaymentOption::class.java)
    Mockito.`when`(option.label).thenReturn(label)
    Mockito.`when`(option.icon()).thenAnswer {
      started.countDown()
      check(release.await(5, TimeUnit.SECONDS))
      loadedDrawable()
    }
    return option
  }

  private fun loadedIcon(label: String): PaymentOption {
    val option = mock(PaymentOption::class.java)
    Mockito.`when`(option.label).thenReturn(label)
    Mockito.`when`(option.icon()).thenReturn(loadedDrawable())
    return option
  }

  private fun loadedDrawable() =
    BitmapDrawable(
      RuntimeEnvironment.getApplication().resources,
      Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
    )

  private fun <T> any(type: Class<T>): T = Mockito.any(type)
}
