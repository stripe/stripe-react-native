package com.reactnativestripesdk

import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.stripe.android.customersheet.CustomerSheet
import com.stripe.android.customersheet.CustomerSheetResult
import com.stripe.android.customersheet.PaymentOptionSelection
import com.stripe.android.paymentsheet.model.PaymentOption
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * After Customer Sheet closes, loading the payment icon must not let a later present steal the first call's answer.
 */
@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class CustomerSheetPresentRaceTest {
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
  fun secondPresentWhileTheFirstIconLoadsSettlesEachCallWithItsOwnResult() = runTest {
    val manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), FakePromise())
    val sheet = mock(CustomerSheet::class.java)
    ReflectionHelpers.setField(manager, "customerSheet", sheet)
    val iconStarted = CountDownLatch(1)
    val releaseIcon = CountDownLatch(1)
    try {
      val first = FakePromise()
      manager.present(first, null)
      shadowOf(Looper.getMainLooper()).idle()
      activityController.pause()

      deliverResult(manager, selectedResult("Visa 1111", holdingIcon(iconStarted, releaseIcon)))
      assertThat(iconStarted.await(5, TimeUnit.SECONDS)).isTrue()

      activityController.resume()
      val second = FakePromise()
      manager.present(second, null)
      shadowOf(Looper.getMainLooper()).idle()

      activityController.pause()
      releaseIcon.countDown()
      val firstResult = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(firstResult.getMap("paymentOption")?.getString("label")).isEqualTo("Visa 1111")
      first.ensureAllEventsConsumed()
      second.resolveCalls.expectNoEvents()

      deliverResult(manager, selectedResult("Visa 4242", loadedIcon()))
      shadowOf(Looper.getMainLooper()).idle()
      val secondResult = second.resolveCalls.awaitItem().value as ReadableMap
      assertThat(secondResult.getMap("paymentOption")?.getString("label")).isEqualTo("Visa 4242")
      second.ensureAllEventsConsumed()
      // Each answer ends its own call's keep-awake task, so none is left.
      assertThat(HeadlessJsTaskContext.getInstance(context).hasActiveTasks()).isFalse()
    } finally {
      releaseIcon.countDown()
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  private fun deliverResult(
    manager: CustomerSheetManager,
    result: CustomerSheetResult,
  ) {
    ReflectionHelpers.callInstanceMethod<Unit>(
      manager,
      "handleResult",
      ClassParameter.from(CustomerSheetResult::class.java, result),
    )
  }

  private fun holdingIcon(
    started: CountDownLatch,
    release: CountDownLatch,
  ): PaymentOption {
    val option = mock(PaymentOption::class.java)
    Mockito.`when`(option.label).thenReturn("Visa 1111")
    Mockito.`when`(option.icon()).thenAnswer {
      started.countDown()
      check(release.await(5, TimeUnit.SECONDS))
      loadedDrawable()
    }
    return option
  }

  private fun loadedIcon(): PaymentOption {
    val option = mock(PaymentOption::class.java)
    Mockito.`when`(option.label).thenReturn("Visa 4242")
    Mockito.`when`(option.icon()).thenReturn(loadedDrawable())
    return option
  }

  private fun selectedResult(
    label: String,
    option: PaymentOption,
  ): CustomerSheetResult.Selected {
    Mockito.`when`(option.label).thenReturn(label)
    val selection = mock(PaymentOptionSelection.GooglePay::class.java)
    Mockito.`when`(selection.paymentOption).thenReturn(option)
    return mock(CustomerSheetResult.Selected::class.java).also {
      Mockito.`when`(it.selection).thenReturn(selection)
    }
  }

  private fun loadedDrawable() =
    BitmapDrawable(
      RuntimeEnvironment.getApplication().resources,
      Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
    )
}
