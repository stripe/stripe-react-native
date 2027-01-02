package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.utils.readableArrayOf
import com.stripe.android.Stripe
import com.stripe.android.customersheet.CustomerSheet
import com.stripe.android.customersheet.CustomerSheetResult
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripePaymentsModuleCustomerSheetTest {
  @After
  fun tearDown() {
    LiveSheet.reset()
  }

  @Test
  fun customerSheetRequestCallback_resolvesOnceAfterComplete() = runTest {
    runWithModule { module ->
      val manager = CustomerSheetManager(
        BridgeReactContext(RuntimeEnvironment.getApplication()),
        JavaOnlyMap(),
        JavaOnlyMap(),
        FakePromise(),
      )
      val waiter = manager.customerSheetRequests.begin("req_1")
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      assertSettlesOnce { promise ->
        module.customerSheetRequestCallback(
          JavaOnlyMap.of("requestId", "req_1", "clientSecret", "seti_secret"),
          promise,
        )
      }
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("seti_secret")

      val duplicate = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "req_1", "clientSecret", "again"),
        duplicate,
      )
      val duplicateResult = duplicate.resolveCalls.awaitItem().value as ReadableMap
      assertThat(duplicateResult.getMap("error")?.getString("code")).isEqualTo("Failed")
    }
  }

  @Test
  fun customerSheetRequestCallback_unknownAndMissingIdsSettleFailed() = runTest {
    runWithModule { module ->
      val missing = FakePromise()
      module.customerSheetRequestCallback(JavaOnlyMap(), missing)
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertThat(missingResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(missingResult.getMap("error")?.getString("message"))
        .isEqualTo("Missing Customer Sheet request ID")

      val unknown = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "unknown"),
        unknown,
      )
      val unknownResult = unknown.resolveCalls.awaitItem().value as ReadableMap
      assertThat(unknownResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(unknownResult.getMap("error")?.getString("message"))
        .isEqualTo("Unknown or completed Customer Sheet request ID")
    }
  }

  @Test
  fun failedInitAfterAGoodOneKeepsTheOldSheetAndItsRequests() = runTest {
    runWithInstalledClient { module, _, _ ->
      val first = FakePromise()
      module.initCustomerSheet(goodInitParams(), JavaOnlyMap(), null, false, first)
      shadowOf(Looper.getMainLooper()).idle()
      val firstResult = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(firstResult.hasKey("error")).isFalse()
      first.ensureAllEventsConsumed()

      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
      val waiter = manager.customerSheetRequests.begin("req_keep")

      val failed = FakePromise()
      module.initCustomerSheet(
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
      assertThat(failedResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      failed.ensureAllEventsConsumed()

      assertThat(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
        .isSameInstanceAs(manager)
      assertThat(waiter.isCompleted).isFalse()

      val answer = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "req_keep", "clientSecret", "seti_kept"),
        answer,
      )
      val answerResult = answer.resolveCalls.awaitItem().value as ReadableMap
      assertThat(answerResult.hasKey("error")).isFalse()
      answer.ensureAllEventsConsumed()
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("seti_kept")

      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)
      val present = FakePromise()
      module.presentCustomerSheet(JavaOnlyMap(), present)
      shadowOf(Looper.getMainLooper()).idle()
      present.ensureAllEventsConsumed()
      org.mockito.Mockito.verify(sheet).present()
    }
  }

  @Test
  fun anotherClientOnTheEphemeralKeyPathResolvesClientMismatchAndKeepsTheOldSheet() = runTest {
    assertMismatchKeepsTheOldSheet(goodInitParams())
  }

  @Test
  fun anotherClientOnTheCustomerSessionPathResolvesClientMismatchAndKeepsTheOldSheet() = runTest {
    assertMismatchKeepsTheOldSheet(
      JavaOnlyMap.of(
        "merchantDisplayName",
        "Customer Sheet present test",
        "intentConfiguration",
        JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
      ),
    )
  }

  @Test
  fun successfulReinitFailsTheOldSheetsOpenRequests() = runTest {
    runWithInstalledClient { module, _, _ ->
      val first = FakePromise()
      module.initCustomerSheet(goodInitParams(), JavaOnlyMap(), null, false, first)
      shadowOf(Looper.getMainLooper()).idle()
      first.resolveCalls.awaitItem()
      first.ensureAllEventsConsumed()

      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
      val waiter = manager.customerSheetRequests.begin("req_old")

      val second = FakePromise()
      module.initCustomerSheet(goodInitParams(), JavaOnlyMap(), null, false, second)
      shadowOf(Looper.getMainLooper()).idle()
      val secondResult = second.resolveCalls.awaitItem().value as ReadableMap
      assertThat(secondResult.hasKey("error")).isFalse()
      second.ensureAllEventsConsumed()

      assertThat(waiter.isCompleted).isTrue()
      assertThat(
        ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"),
      ).isNotSameInstanceAs(manager)
    }
  }

  @Test
  fun invalidateBeforePostedPresentSettlesDestroyed() = runTest {
    runWithInstalledClient { module, _, _ ->
      val init = FakePromise()
      module.initCustomerSheet(goodInitParams(), JavaOnlyMap(), null, false, init)
      shadowOf(Looper.getMainLooper()).idle()
      init.resolveCalls.awaitItem()
      init.ensureAllEventsConsumed()

      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)

      val present = FakePromise()
      module.presentCustomerSheet(JavaOnlyMap(), present)
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()

      val result = present.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo("CustomerSheet was destroyed.")
      present.ensureAllEventsConsumed()
    }
  }

  @Test
  fun destroyedManagerSettlesAnOpenPresent() = runTest {
    runWithManager { manager, activityController ->
      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)
      val present = FakePromise()
      manager.present(present, null)
      shadowOf(Looper.getMainLooper()).idle()
      activityController.pause()

      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()

      val result = present.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo("CustomerSheet was destroyed.")
      present.ensureAllEventsConsumed()
      assertThat(
        LiveSheet.tryTakeSheet(
          Any(),
          activityController.get(),
          ReflectionHelpers.getField(manager, "context"),
        ),
      ).isTrue()
    }
  }

  @Test
  fun secondPresentAnswerIsIgnored() = runTest {
    runWithManager { manager, _ ->
      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)
      val present = FakePromise()
      manager.present(present, 5_000)
      shadowOf(Looper.getMainLooper()).idle()

      manager.handleResult(canceledResult())
      shadowOf(Looper.getMainLooper()).idle()
      val first = present.resolveCalls.awaitItem().value as ReadableMap
      assertThat(first.getMap("error")?.getString("code")).isEqualTo("Canceled")

      manager.handleResult(canceledResult())
      shadowOf(Looper.getMainLooper()).idle()
      present.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<Any?>(manager, "presentPromise")).isNull()
      assertThat(ReflectionHelpers.getField<Any?>(manager, "timeoutRunnable")).isNull()
      assertThat(ReflectionHelpers.getField<Any?>(manager, "timeoutCallbacks")).isNull()
    }
  }

  @Test
  fun secondPresentIsRefusedWhileTheFirstIsOpen() = runTest {
    runWithManager { manager, activityController ->
      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)
      val first = FakePromise()
      manager.present(first, null)
      shadowOf(Looper.getMainLooper()).idle()
      activityController.pause()

      val second = FakePromise()
      manager.present(second, null)
      shadowOf(Looper.getMainLooper()).idle()
      val refused = second.resolveCalls.awaitItem().value as ReadableMap
      assertThat(refused.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(refused.getMap("error")?.getString("message")).isEqualTo(LiveSheet.MESSAGE)
      second.ensureAllEventsConsumed()

      manager.handleResult(canceledResult())
      shadowOf(Looper.getMainLooper()).idle()
      val firstResult = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(firstResult.getMap("error")?.getString("code")).isEqualTo("Canceled")
      first.ensureAllEventsConsumed()

      shadowOf(Looper.getMainLooper()).idle()
      assertThat(
        LiveSheet.tryTakeSheet(
          Any(),
          activityController.get(),
          ReflectionHelpers.getField(manager, "context"),
        ),
      ).isTrue()
    }
  }

  @Test
  fun presentRightAfterInitializeUsesTheNewManager() = runTest {
    runWithInstalledClient { module, _, _ ->
      val init = FakePromise()
      module.initCustomerSheet(goodInitParams(), JavaOnlyMap(), null, false, init)
      assertThat(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
        .isNull()

      val present = FakePromise()
      module.presentCustomerSheet(JavaOnlyMap(), present)

      shadowOf(Looper.getMainLooper()).runOneTask()
      val initResult = init.resolveCalls.awaitItem().value as ReadableMap
      assertThat(initResult.hasKey("error")).isFalse()
      init.ensureAllEventsConsumed()

      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)

      shadowOf(Looper.getMainLooper()).idle()
      present.ensureAllEventsConsumed()
      org.mockito.Mockito.verify(sheet).present()
    }
  }

  @Test
  fun initCustomerSheet_withBothSecretsResolvesOnce() = runTest {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    val promise = FakePromise()
    val arguments =
      JavaOnlyMap.of(
        "merchantDisplayName",
        "Promise settle test",
        "customerId",
        "cus_test",
        "customerEphemeralKeySecret",
        "ek_test",
        "intentConfiguration",
        JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
      )
    val manager = CustomerSheetManager(context, arguments, JavaOnlyMap(), promise)
    try {
      manager.create()
      shadowOf(Looper.getMainLooper()).idle()
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .contains("but not both")
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      activityController.pause().stop().destroy()
    }
  }

  private suspend fun assertSettlesOnce(block: (FakePromise) -> Unit) {
    val promise = FakePromise()
    block(promise)
    val value = promise.resolveCalls.awaitItem().value
    assertThat(value).isInstanceOf(WritableMap::class.java)
    assertThat((value as ReadableMap).hasKey("error")).isFalse()
    promise.ensureAllEventsConsumed()
  }

  private suspend fun runWithModule(block: suspend (StripePaymentsModule) -> Unit) {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    try {
      block(module)
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }

  private fun canceledResult(): CustomerSheetResult {
    val constructor =
      CustomerSheetResult.Canceled::class.java.getDeclaredConstructor(
        com.stripe.android.customersheet.PaymentOptionSelection::class.java,
      )
    constructor.isAccessible = true
    return constructor.newInstance(null)
  }

  private suspend fun assertMismatchKeepsTheOldSheet(params: ReadableMap) {
    runWithInstalledClient { module, _, _ ->
      val first = FakePromise()
      module.initCustomerSheet(params, JavaOnlyMap(), null, false, first)
      shadowOf(Looper.getMainLooper()).idle()
      val firstResult = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(firstResult.hasKey("error")).isFalse()
      first.ensureAllEventsConsumed()

      val manager =
        checkNotNull(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
      val waiter = manager.customerSheetRequests.begin("req_mismatch")

      val failed = FakePromise()
      module.initCustomerSheet(
        params,
        JavaOnlyMap(),
        JavaOnlyMap.of("publishableKey", "pk_test_customer_sheet_other"),
        false,
        failed,
      )
      shadowOf(Looper.getMainLooper()).idle()
      val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
      assertThat(failedResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(failedResult.getMap("error")?.getString("stripeErrorCode")).isEqualTo("client_mismatch")
      failed.ensureAllEventsConsumed()

      assertThat(ReflectionHelpers.getField<CustomerSheetManager?>(module, "customerSheetManager"))
        .isSameInstanceAs(manager)
      assertThat(waiter.isCompleted).isFalse()

      val answer = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "req_mismatch", "clientSecret", "seti_kept"),
        answer,
      )
      val answerResult = answer.resolveCalls.awaitItem().value as ReadableMap
      assertThat(answerResult.hasKey("error")).isFalse()
      answer.ensureAllEventsConsumed()
      assertThat(waiter.isCompleted).isTrue()

      val sheet = mock(CustomerSheet::class.java)
      ReflectionHelpers.setField(manager, "customerSheet", sheet)
      val present = FakePromise()
      module.presentCustomerSheet(JavaOnlyMap(), present)
      shadowOf(Looper.getMainLooper()).idle()
      present.ensureAllEventsConsumed()
      org.mockito.Mockito.verify(sheet).present()
    }
  }

  private fun goodInitParams() =
    JavaOnlyMap.of(
      "merchantDisplayName",
      "Customer Sheet present test",
      "customerId",
      "cus_test",
      "customerEphemeralKeySecret",
      "ek_test",
    )

  private suspend fun runWithInstalledClient(
    block: suspend (
      StripePaymentsModule,
      BridgeReactContext,
      ActivityController<FragmentActivity>,
    ) -> Unit,
  ) {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    lateinit var module: StripePaymentsModule
    val context =
      object : BridgeReactContext(application) {
        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          if (nativeModuleInterface.isInstance(module)) nativeModuleInterface.cast(module) else null

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          if (jsInterface == DeviceEventManagerModule.RCTDeviceEventEmitter::class.java) {
            requireNotNull(
              jsInterface.cast(
                object : DeviceEventManagerModule.RCTDeviceEventEmitter {
                  override fun emit(
                    eventName: String,
                    data: Any?,
                  ) {
                    // Init only needs a module that can receive adapter events.
                  }
                },
              ),
            )
          } else {
            mock(jsInterface)
          }
      }
    module = StripePaymentsModule(context)
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_customer_sheet"),
      "pk_test_customer_sheet",
      null,
    )
    module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(activityController.get())
    try {
      block(module, context, activityController)
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      if (!activityController.get().isDestroyed) {
        activityController.pause().stop().destroy()
      }
      StripeClientHolder.clear()
    }
  }

  private suspend fun runWithManager(
    block: suspend (CustomerSheetManager, ActivityController<FragmentActivity>) -> Unit,
  ) {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    val manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), FakePromise())
    try {
      block(manager, activityController)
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
