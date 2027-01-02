package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.google.common.truth.Truth.assertThat
import com.stripe.android.PaymentConfiguration
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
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
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(ReactNativeSdkInternal::class)
class PaymentSheetIdTest {
  @Test
  fun presentWithoutASheetKeepsTheMissingInitMessageForTheRootId() = runManager { manager, _ ->
    val present = FakePromise()
    manager.present(present, null, "legacy-root-payment-sheet")
    shadowOf(Looper.getMainLooper()).idle()
    val result = present.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(
        "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
      )
    present.ensureAllEventsConsumed()
  }

  @Test
  fun confirmWithoutASheetKeepsTheMissingInitMessageForTheRootId() = runManager { manager, _ ->
    val confirm = FakePromise()
    manager.confirmPayment(confirm, "legacy-root-payment-sheet")
    val result = confirm.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(
        "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
      )
    confirm.ensureAllEventsConsumed()
  }

  @Test
  fun presentAndConfirmKeepTheMissingInitMessageWhileTheFirstCustomFlowLoadIsRunning() =
    runManager { manager, _ ->
      val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
      val controller = mock(PaymentSheet.FlowController::class.java)
      Mockito.doAnswer { invocation ->
        callbacks.add(invocation.getArgument(2))
        null
      }.`when`(controller).configureWithPaymentIntent(
        any(String::class.java),
        any(PaymentSheet.Configuration::class.java),
        any(PaymentSheet.FlowController.ConfigCallback::class.java),
      )
      val settings = withSettings().defaultAnswer(RETURNS_SELF)
      mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
        Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
      }.use {
        val load = FakePromise()
        manager.configure(
          JavaOnlyMap.of(
            "merchantDisplayName", "Promise test",
            "paymentIntentClientSecret", "pi_test_secret_test",
            "customFlow", true,
            "sheetId", "legacy-root-payment-sheet",
          ),
          load,
        )
        load.resolveCalls.expectNoEvents()

        val present = FakePromise()
        manager.present(present, null, "legacy-root-payment-sheet")
        shadowOf(Looper.getMainLooper()).idle()
        val presentResult = present.resolveCalls.awaitItem().value as ReadableMap
        assertThat(presentResult.getMap("error")?.getString("message"))
          .isEqualTo(
            "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
          )
        present.ensureAllEventsConsumed()

        val confirm = FakePromise()
        manager.confirmPayment(confirm, "legacy-root-payment-sheet")
        val confirmResult = confirm.resolveCalls.awaitItem().value as ReadableMap
        assertThat(confirmResult.getMap("error")?.getString("message"))
          .isEqualTo(
            "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
          )
        confirm.ensureAllEventsConsumed()

        callbacks.single().onConfigured(false, IllegalStateException("configure failed"))
        load.resolveCalls.awaitItem()

        val presentAfterFail = FakePromise()
        manager.present(presentAfterFail, null, "legacy-root-payment-sheet")
        shadowOf(Looper.getMainLooper()).idle()
        val failedPresent = presentAfterFail.resolveCalls.awaitItem().value as ReadableMap
        assertThat(failedPresent.getMap("error")?.getString("message"))
          .isEqualTo(
            "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
          )
        presentAfterFail.ensureAllEventsConsumed()
      }
    }

  @Test
  fun presentWithAWrongSheetIdFailsBeforeTakingTheLiveSheet() = runManager { manager, _ ->
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      load,
    )
    load.resolveCalls.awaitItem()

    val present = FakePromise()
    manager.present(present, null, "sheet-b")
    shadowOf(Looper.getMainLooper()).idle()
    val result = present.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    present.ensureAllEventsConsumed()
  }

  @Test
  fun confirmWithAWrongSheetIdFailsAndKeepsTheLoadedId() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { invocation ->
      callbacks.add(invocation.getArgument(2))
      null
    }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "Promise test",
          "paymentIntentClientSecret", "pi_test_secret_test",
          "customFlow", true,
          "sheetId", "sheet-a",
        ),
        load,
      )
      callbacks.single().onConfigured(true, null)
      load.resolveCalls.awaitItem()

      val wrong = FakePromise()
      manager.confirmPayment(wrong, "sheet-b")
      val wrongResult = wrong.resolveCalls.awaitItem().value as ReadableMap
      assertThat(wrongResult.getMap("error")?.getString("message"))
        .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
      wrong.ensureAllEventsConsumed()

      val missing = FakePromise()
      manager.confirmPayment(missing, null)
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertThat(missingResult.getMap("error")?.getString("message"))
        .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
      missing.ensureAllEventsConsumed()
      assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
    }
  }

  @Test
  fun oldApiPresentFailsAfterANewApiLoadAndTheReverse() = runManager { manager, _ ->
    val first = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      first,
    )
    first.resolveCalls.awaitItem()

    val oldPresent = FakePromise()
    manager.present(oldPresent, null, null)
    shadowOf(Looper.getMainLooper()).idle()
    assertThat((oldPresent.resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("message"))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")

    val second = FakePromise()
    manager.configure(sheetArguments(), second)
    second.resolveCalls.awaitItem()

    val newPresent = FakePromise()
    manager.present(newPresent, null, "sheet-a")
    shadowOf(Looper.getMainLooper()).idle()
    assertThat((newPresent.resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("message"))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")

    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { callbacks.add(it.getArgument(2)) }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val customFlow = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "Promise test",
          "paymentIntentClientSecret", "pi_test_secret_flow",
          "customFlow", true,
        ),
        customFlow,
      )
      callbacks.single().onConfigured(true, null)
      customFlow.resolveCalls.awaitItem()
    }
    assertThat(manager.loadedSheetId).isNull()

    val oldPresentAfterCustomFlow = FakePromise()
    manager.present(oldPresentAfterCustomFlow, null, null)
    shadowOf(Looper.getMainLooper()).idle()
    oldPresentAfterCustomFlow.resolveCalls.expectNoEvents()
  }

  @Test
  fun reloadReplacesTheLoadedSheetId() = runManager { manager, _ ->
    val first = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      first,
    )
    first.resolveCalls.awaitItem()
    val reload = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_next",
        "sheetId", "sheet-b",
      ),
      reload,
    )
    reload.resolveCalls.awaitItem()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")
    assertThat(manager.matchesLoadedSheetId("sheet-b")).isTrue()
    assertThat(manager.matchesLoadedSheetId("sheet-a")).isFalse()
  }

  @Test
  fun matchingIdUpdateKeepsTheLoadedId() = runManager { manager, _ ->
    val first = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      first,
    )
    first.resolveCalls.awaitItem()
    val update = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_updated",
        "sheetId", "sheet-a",
        "update", true,
      ),
      update,
    )
    update.resolveCalls.awaitItem()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
    assertThat(manager.matchesLoadedSheetId("sheet-a")).isTrue()
  }

  @Test
  fun loadOfADifferentSheetFailsWhilePresentIsInProgress() = runManager { manager, _ ->
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      load,
    )
    load.resolveCalls.awaitItem()

    val present = FakePromise()
    manager.present(present, null, "sheet-a")
    shadowOf(Looper.getMainLooper()).idle()
    present.resolveCalls.expectNoEvents()

    val other = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_next",
        "sheetId", "sheet-b",
      ),
      other,
    )
    val result = other.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(PaymentSheetManager.PRESENT_ALREADY_IN_PROGRESS)
    assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
    other.ensureAllEventsConsumed()
  }

  @Test
  fun loadOfADifferentSheetFailsWhileConfirmIsInProgress() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { callbacks.add(it.getArgument(2)) }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "Promise test",
          "paymentIntentClientSecret", "pi_test_secret_test",
          "customFlow", true,
          "sheetId", "sheet-a",
        ),
        load,
      )
      callbacks.single().onConfigured(true, null)
      load.resolveCalls.awaitItem()

      val confirm = FakePromise()
      manager.confirmPayment(confirm, "sheet-a")
      shadowOf(Looper.getMainLooper()).idle()

      val other = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "Promise test",
          "paymentIntentClientSecret", "pi_test_secret_next",
          "sheetId", "sheet-b",
        ),
        other,
      )
      val result = other.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("message"))
        .isEqualTo(PaymentSheetManager.CONFIRM_ALREADY_IN_PROGRESS)
      assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
      other.ensureAllEventsConsumed()
    }
  }

  @Test
  fun loadAfterThePresentingHostDiesDoesNotBlockALaterSheet() = runManager { manager, activity ->
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      load,
    )
    load.resolveCalls.awaitItem()

    val present = FakePromise()
    manager.present(present, null, "sheet-a")
    shadowOf(Looper.getMainLooper()).idle()

    activity.finish()
    shadowOf(Looper.getMainLooper()).idle()

    val nextActivity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val managerContext =
      ReflectionHelpers.getField<BridgeReactContext>(manager, "context")
    managerContext.onHostResume(nextActivity.get())

    val second = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_next",
        "sheetId", "sheet-b",
      ),
      second,
    )
    second.resolveCalls.awaitItem()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")

    val third = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_third",
        "sheetId", "sheet-c",
      ),
      third,
    )
    val thirdResult = third.resolveCalls.awaitItem().value as ReadableMap
    assertThat(thirdResult.hasKey("error")).isFalse()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-c")
  }

  @Test
  fun aPassedClientKeyIsTheOneConfigured() = runManager { manager, _ ->
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "client",
        JavaOnlyMap.of(
          "publishableKey", "pk_test_passed_sheet",
          "stripeAccountId", "acct_passed_sheet",
        ),
      ),
      load,
    )
    load.resolveCalls.awaitItem()
    val configuration =
      ReflectionHelpers.getField<PaymentSheet.Configuration>(manager, "paymentSheetConfiguration")
    val apiConfiguration =
      configuration.javaClass.methods
        .first { it.name.startsWith("getApiConfiguration") }
        .invoke(configuration)
    assertThat(apiConfiguration).isNotNull()
    val publishableKey =
      apiConfiguration!!
        .javaClass
        .methods
        .first { it.name.startsWith("getPublishableKey") }
        .invoke(apiConfiguration) as String
    val stripeAccountId =
      apiConfiguration
        .javaClass
        .methods
        .first { it.name.startsWith("getStripeAccountId") }
        .invoke(apiConfiguration) as String
    assertThat(publishableKey).isEqualTo("pk_test_passed_sheet")
    assertThat(stripeAccountId).isEqualTo("acct_passed_sheet")
  }

  @Test
  fun aPassedClientWithoutAPublishableKeyFails() = runManager { manager, _ ->
    val load = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "client",
        JavaOnlyMap.of("stripeAccountId", "acct_passed"),
      ),
      load,
    )
    val result = load.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message")).isEqualTo("You must provide publishableKey")
  }

  @Test
  fun updateWithADifferentSheetIdFailsAndKeepsTheLoadedId() = runManager { manager, _ ->
    val first = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      first,
    )
    first.resolveCalls.awaitItem()
    val second = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_next",
        "sheetId", "sheet-b",
      ),
      second,
    )
    second.resolveCalls.awaitItem()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")

    val update = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_stale",
        "sheetId", "sheet-a",
        "update", true,
      ),
      update,
    )
    val result = update.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")
    update.ensureAllEventsConsumed()
  }

  @Test
  fun aSheetWithAnIdDoesNotUseTheOldEmitter() = runTest {
    val harness = confirmEventHarness()
    try {
      harness.module.paymentSheetManager =
        PaymentSheetManager(harness.context, sheetArguments(), FakePromise()).also {
          it.loadedSheetId = "sheet-a"
        }
      // emitPaymentSheetConfirm writes sheetId onto the map before the typed
      // TurboModule emit. CxxCallbackImpl cannot be set from these unit tests,
      // so the typed emit may throw; the map still has to carry sheet-a.
      val params =
        com.facebook.react.bridge.Arguments.createMap().apply {
          putString("requestId", "req_typed")
        }
      try {
        harness.module.emitPaymentSheetConfirm(params)
      } catch (_: NullPointerException) {
        // Typed emitter callback is unset in this unit test.
      }
      assertThat(params.getString("sheetId")).isEqualTo("sheet-a")
      assertThat(harness.confirmPayloads).isEmpty()
    } finally {
      harness.release()
    }
  }

  @Test
  fun failedSecondCreateLeavesTheFirstSheetUsable() = runManager { manager, _ ->
    val first = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-a",
      ),
      first,
    )
    first.resolveCalls.awaitItem()

    val failed = FakePromise()
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "",
        "paymentIntentClientSecret", "pi_test_secret_next",
        "sheetId", "sheet-b",
      ),
      failed,
    )
    val result = failed.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("merchantDisplayName cannot be empty or null.")
    assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
    failed.ensureAllEventsConsumed()

    val present = FakePromise()
    manager.present(present, null, "sheet-a")
    shadowOf(Looper.getMainLooper()).idle()
    present.resolveCalls.expectNoEvents()
  }

  @Test
  fun failedSecondFlowControllerCreateLeavesTheFirstUsable() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = mock(PaymentSheet.FlowController::class.java)
    Mockito.doAnswer { callbacks.add(it.getArgument(2)) }.`when`(controller).configureWithPaymentIntent(
      any(String::class.java),
      any(PaymentSheet.Configuration::class.java),
      any(PaymentSheet.FlowController.ConfigCallback::class.java),
    )
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val first = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "Promise test",
          "paymentIntentClientSecret", "pi_test_secret_flow",
          "customFlow", true,
          "sheetId", "sheet-a",
        ),
        first,
      )
      callbacks.single().onConfigured(true, null)
      first.resolveCalls.awaitItem()

      val failed = FakePromise()
      manager.configure(
        JavaOnlyMap.of(
          "merchantDisplayName", "",
          "paymentIntentClientSecret", "pi_test_secret_next",
          "customFlow", true,
          "sheetId", "sheet-b",
        ),
        failed,
      )
      val result = failed.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("message"))
        .isEqualTo("merchantDisplayName cannot be empty or null.")
      assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
      failed.ensureAllEventsConsumed()

      val present = FakePromise()
      manager.present(present, null, "sheet-a")
      shadowOf(Looper.getMainLooper()).idle()
      present.resolveCalls.expectNoEvents()
    }
  }

  private fun runManager(block: suspend (PaymentSheetManager, FragmentActivity) -> Unit) =
    runTest {
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      context.onHostResume(activityController.get())
      PaymentConfiguration.init(context, "pk_test_payment_sheet_promise")
      val manager = PaymentSheetManager(context, sheetArguments(), FakePromise())
      try {
        block(manager, activityController.get())
      } finally {
        manager.destroy()
        LiveSheet.reset()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.pause().stop().destroy()
      }
    }

  private fun confirmEventHarness(): ConfirmEventHarness {
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(RuntimeEnvironment.getApplication())
    lateinit var module: StripePaymentsModule
    val confirmPayloads = mutableListOf<ReadableMap>()
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          if (nativeModuleInterface.isInstance(module)) {
            nativeModuleInterface.cast(module)
          } else {
            null
          }

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T {
          if (jsInterface != DeviceEventManagerModule.RCTDeviceEventEmitter::class.java) {
            return jsInterface.cast(mock(jsInterface))
          }
          return requireNotNull(
            jsInterface.cast(
              object : DeviceEventManagerModule.RCTDeviceEventEmitter {
                override fun emit(
                  eventName: String,
                  data: Any?,
                ) {
                  val payload = data as? ReadableMap ?: return
                  when (eventName) {
                    "onConfirmHandlerCallback" -> {
                      confirmPayloads.add(payload)
                      module.intentCreationCallback(
                        JavaOnlyMap.of(
                          "clientSecret",
                          "pi_sheet_secret_sheet",
                          "requestId",
                          payload.getString("requestId"),
                        ),
                        FakePromise(),
                      )
                    }
                    "onConfirmationTokenHandlerCallback" -> {
                      module.confirmationTokenCreationCallback(
                        JavaOnlyMap.of(
                          "clientSecret",
                          "ct_sheet_secret_sheet",
                          "requestId",
                          payload.getString("requestId"),
                        ),
                        FakePromise(),
                      )
                    }
                  }
                }
              },
            ),
          )
        }
      }
    module = StripePaymentsModule(context)
    module.initialize()
    return ConfirmEventHarness(context, module, confirmPayloads)
  }

  private fun <T> any(type: Class<T>): T = Mockito.any(type)

  private fun sheetArguments() =
    JavaOnlyMap.of(
      "merchantDisplayName", "Promise test",
      "paymentIntentClientSecret", "pi_test_secret_test",
    )

  private class ConfirmEventHarness(
    val context: BridgeReactContext,
    val module: StripePaymentsModule,
    val confirmPayloads: MutableList<ReadableMap>,
  ) {
    fun release() {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }
}
