package com.reactnativestripesdk

import android.app.Activity
import android.os.Bundle
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.customersheet.CustomerSheet
import com.stripe.android.customersheet.CustomerSheetResult
import com.stripe.android.customersheet.CustomerSheetResultCallback
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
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
class CustomerSheetTimeoutTest {
  @After
  fun tearDown() {
    LiveSheet.reset()
  }

  @Test
  fun timeoutWithoutAStripeCallbackResolvesTimeout() =
    runScenario {
      presentWithTimeout()
      openSheet()
      runOutTimeout()

      assertThat(sheet.isFinishing).isTrue()
      val result = presentPromise.awaitResult()
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Timeout")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo("The payment has timed out.")
    }

  @Test
  fun resultBeforeTheTimeoutWinsAndTheOldTimerDoesNothingToALaterPresent() =
    runScenario {
      presentWithTimeout()
      openSheet()
      deliver(selectedResult())
      val first = presentPromise.awaitResult()
      assertThat(first.getMap("error")).isNull()

      finishSheet()
      presentPromise.ensureAllEventsConsumed()

      val laterPromise = FakePromise()
      manager.present(laterPromise, null)
      shadowOf(Looper.getMainLooper()).idle()
      runOutTimeout()
      deliver(canceledResult())
      assertThat(laterPromise.awaitErrorCode()).isEqualTo("Canceled")
      laterPromise.ensureAllEventsConsumed()
    }

  @Test
  fun resultDeliveredAfterTheTimeoutIsIgnoredAndThePromiseResolvesOnce() =
    runScenario {
      presentWithTimeout()
      openSheet()
      runOutTimeout()
      val result = presentPromise.awaitResult()
      // A result Stripe still delivers after the timeout must not replace Timeout
      // or resolve the promise a second time.
      deliver(selectedResult())
      deliver(canceledResult())
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Timeout")
      presentPromise.ensureAllEventsConsumed()
    }

  @Test
  fun resultArrivingAsTheTimeoutRunsOutIsNotLost() =
    runScenario {
      presentWithTimeout()
      openSheet()
      deliver(selectedResult())
      runOutTimeout()
      val result = presentPromise.awaitResult()
      assertThat(result.getMap("error")).isNull()
      presentPromise.ensureAllEventsConsumed()
    }

  @Test
  fun cancelBeforeTheTimeoutReturnsCanceled() =
    runScenario {
      presentWithTimeout()
      openSheet()
      deliver(canceledResult())
      assertThat(presentPromise.awaitErrorCode()).isEqualTo("Canceled")

      finishSheet()
      val laterPromise = FakePromise()
      manager.present(laterPromise, null)
      shadowOf(Looper.getMainLooper()).idle()
      runOutTimeout()
      deliver(selectedResult())
      val later = laterPromise.awaitResult()
      assertThat(later.getMap("error")).isNull()
      presentPromise.ensureAllEventsConsumed()
      laterPromise.ensureAllEventsConsumed()
    }

  @Test
  fun presentWithoutACreatedSheetResolvesTheMissingInitError() =
    runTest {
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = reactContext()
      context.onHostResume(activityController.get())
      val manager =
        CustomerSheetManager(
          context,
          JavaOnlyMap.of("merchantDisplayName", "Timeout test"),
          JavaOnlyMap(),
          FakePromise(),
        )
      val presentPromise = FakePromise()
      try {
        manager.present(presentPromise, TIMEOUT_MS)
        shadowOf(Looper.getMainLooper()).idle()
        assertThat(presentPromise.awaitErrorCode()).isEqualTo("Failed")
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(TIMEOUT_MS))
        presentPromise.ensureAllEventsConsumed()
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.pause().stop().destroy()
      }
    }

  @Test
  fun timeoutReleasesTheLiveSheetSlotForTheNextPresent() =
    runScenario {
      presentWithTimeout()
      openSheet()
      activityController.pause()
      runOutTimeout()
      assertThat(presentPromise.awaitErrorCode()).isEqualTo("Timeout")
      presentPromise.ensureAllEventsConsumed()

      assertThat(
        LiveSheet.tryTakeSheet(
          Any(),
          activityController.get(),
          managerContext,
        ),
      ).isTrue()
      LiveSheet.reset()

      activityController.resume()
      val laterPromise = FakePromise()
      manager.present(laterPromise, null)
      shadowOf(Looper.getMainLooper()).idle()
      deliver(canceledResult())
      assertThat(laterPromise.awaitErrorCode()).isEqualTo("Canceled")
      laterPromise.ensureAllEventsConsumed()
    }

  private fun runScenario(block: suspend TimeoutScenario.() -> Unit) {
    lateinit var callback: CustomerSheetResultCallback
    mockConstruction(CustomerSheet::class.java) { _, context ->
      callback =
        context.arguments().filterIsInstance<CustomerSheetResultCallback>().single()
    }.use {
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = reactContext()
      context.onHostResume(activityController.get())
      val initPromise = FakePromise()
      val manager =
        CustomerSheetManager(
          context,
          JavaOnlyMap.of(
            "merchantDisplayName",
            "Timeout test",
            "customerId",
            "cus_test",
            "customerEphemeralKeySecret",
            "ek_test",
          ),
          JavaOnlyMap(),
          initPromise,
        )
      try {
        manager.create()
        shadowOf(Looper.getMainLooper()).idle()
        runTest { initPromise.resolveCalls.awaitItem() }
        initPromise.ensureAllEventsConsumed()
        runTest {
          TimeoutScenario(manager, callback, activityController, context).block()
        }
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.pause().stop().destroy()
      }
    }
  }

  private inner class TimeoutScenario(
    val manager: CustomerSheetManager,
    private val callback: CustomerSheetResultCallback,
    val activityController: org.robolectric.android.controller.ActivityController<FragmentActivity>,
    val managerContext: BridgeReactContext,
  ) {
    val presentPromise = FakePromise()
    lateinit var sheet: Activity

    fun presentWithTimeout() {
      manager.present(presentPromise, TIMEOUT_MS)
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun openSheet() {
      sheet =
        Robolectric
          .buildActivity(Class.forName(CUSTOMER_SHEET_ACTIVITY).asSubclass(Activity::class.java))
          .get()
      val application = RuntimeEnvironment.getApplication()
      ReflectionHelpers.callInstanceMethod<Unit>(
        application,
        "dispatchActivityCreated",
        ClassParameter.from(Activity::class.java, sheet),
        ClassParameter.from(Bundle::class.java, null),
      )
    }

    fun finishSheet() {
      if (!::sheet.isInitialized) {
        return
      }
      sheet.finish()
      ReflectionHelpers.callInstanceMethod<Unit>(
        RuntimeEnvironment.getApplication(),
        "dispatchActivityDestroyed",
        ClassParameter.from(Activity::class.java, sheet),
      )
    }

    fun runOutTimeout() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(TIMEOUT_MS))

    fun deliver(result: CustomerSheetResult) {
      callback.onCustomerSheetResult(result)
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  private suspend fun FakePromise.awaitResult(): ReadableMap =
    resolveCalls.awaitItem().value as ReadableMap

  private suspend fun FakePromise.awaitErrorCode(): String? =
    awaitResult().getMap("error")?.getString("code")

  private fun reactContext(): BridgeReactContext {
    lateinit var module: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          nativeModuleInterface.cast(module)

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(jsInterface.cast(emitter))
      }
    module = StripePaymentsModule(context)
    return context
  }

  private val emitter =
    object : DeviceEventManagerModule.RCTDeviceEventEmitter {
      override fun emit(
        eventName: String,
        data: Any?,
      ) = Unit
    }

  private fun selectedResult(): CustomerSheetResult.Selected =
    mock(CustomerSheetResult.Selected::class.java).also {
      Mockito.`when`(it.selection).thenReturn(null)
    }

  private fun canceledResult(): CustomerSheetResult.Canceled =
    mock(CustomerSheetResult.Canceled::class.java).also {
      Mockito.`when`(it.selection).thenReturn(null)
    }

  private companion object {
    const val CUSTOMER_SHEET_ACTIVITY = "com.stripe.android.customersheet.CustomerSheetActivity"
    const val TIMEOUT_MS = 5_000L
  }
}
