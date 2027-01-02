package com.reactnativestripesdk

import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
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
import com.stripe.android.model.ConfirmationToken
import com.stripe.android.model.PaymentMethod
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
@Suppress("LargeClass")
class PaymentSheetPromiseTest {
  @Test
  fun confirmWithoutAFlowControllerResolvesFailed() = runManager { manager, activity ->
    manager.configure(sheetArguments(), FakePromise().also { initPromises.add(it) })
    shadowOf(Looper.getMainLooper()).idle()

    val confirmPromise = FakePromise()
    manager.confirmPayment(confirmPromise)
    val result = confirmPromise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    confirmPromise.ensureAllEventsConsumed()
  }

  @Test
  fun presentWithTimeoutOnAPausedHostDoesNotFailAsASecondLiveSheet() =
    runTest {
      LiveSheet.reset()
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      managerContext = context
      context.onHostResume(activityController.get())
      PaymentConfiguration.init(context, "pk_test_payment_sheet_promise")
      val manager = PaymentSheetManager(context, sheetArguments(), FakePromise())
      try {
        activityController.pause()
        shadowOf(Looper.getMainLooper()).idle()
        val promise = FakePromise()
        manager.presentWithTimeout(5_000, promise)
        shadowOf(Looper.getMainLooper()).idle()
        val result = promise.resolveCalls.awaitItem().value as ReadableMap
        assertThat(result.getMap("error")?.getString("message")).isNotEqualTo(LiveSheet.MESSAGE)
        promise.ensureAllEventsConsumed()
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.stop().destroy()
        LiveSheet.reset()
      }
    }

  @Test
  fun presentWhileAnotherSheetIsLiveResolvesTheLiveSheetError() =
    runTest {
      LiveSheet.reset()
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      managerContext = context
      context.onHostResume(activityController.get())
      PaymentConfiguration.init(context, "pk_test_payment_sheet_promise")
      val manager = PaymentSheetManager(context, sheetArguments(), FakePromise())
      val holder = Any()
      try {
        assertThat(LiveSheet.tryTakeSheet(holder, activityController.get(), context)).isTrue()
        activityController.pause()
        shadowOf(Looper.getMainLooper()).idle()
        val promise = FakePromise()
        manager.present(promise)
        shadowOf(Looper.getMainLooper()).idle()
        val result = promise.resolveCalls.awaitItem().value as ReadableMap
        assertThat(result.getMap("error")?.getString("message")).isEqualTo(LiveSheet.MESSAGE)
        promise.ensureAllEventsConsumed()
        assertThat(holder).isNotNull()
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.stop().destroy()
        LiveSheet.reset()
      }
    }

  @Test
  fun secondConfirmWhileOneRunsResolvesAlreadyInProgress() = runManager { manager, _ ->
    val controller = mock(PaymentSheet.FlowController::class.java)
    ReflectionHelpers.setField(manager, "flowController", controller)
    ReflectionHelpers.setField(manager, "lastConfigureWasCustomFlow", true)

    val first = FakePromise()
    manager.confirmPayment(first)
    first.resolveCalls.expectNoEvents()

    val second = FakePromise()
    manager.confirmPayment(second)
    val result = second.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(PaymentSheetManager.CONFIRM_ALREADY_IN_PROGRESS)
    first.resolveCalls.expectNoEvents()
    second.ensureAllEventsConsumed()
  }

  @Test
  fun loadWithoutASecretOrIntentConfigurationResolvesFailed() = runManager { manager, _ ->
    val promise = FakePromise()
    manager.configure(
      JavaOnlyMap.of("merchantDisplayName", "Missing secret"),
      promise,
    )
    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message"))
      .contains("paymentIntentClientSecret")
    promise.ensureAllEventsConsumed()
  }

  @Test
  fun destroyingTheManagerSettlesAnOpenConfirm() = runManager { manager, _ ->
    val controller = mock(PaymentSheet.FlowController::class.java)
    ReflectionHelpers.setField(manager, "flowController", controller)
    ReflectionHelpers.setField(manager, "lastConfigureWasCustomFlow", true)

    val confirmPromise = FakePromise()
    manager.confirmPayment(confirmPromise)
    manager.destroy()
    shadowOf(Looper.getMainLooper()).idle()

    val result = confirmPromise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE)
    confirmPromise.ensureAllEventsConsumed()
  }

  @Test
  fun paymentSheetIntentAnswerCompletesOnlyTheMatchingRequest() = runTest {
    val harness = moduleHarness()
    try {
      val sheet = harness.module.paymentSheetIntentCreationResults.begin("req-sheet")
      val embedded = harness.module.embeddedIntentCreationResults.begin("req-embed")
      val promise = FakePromise()

      harness.module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_sheet", "requestId", "req-sheet"),
        promise,
      )

      assertThat(sheet.isCompleted).isTrue()
      assertThat(sheet.getCompleted().getString("clientSecret")).isEqualTo("pi_sheet")
      assertThat(embedded.isCompleted).isFalse()
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    } finally {
      harness.release()
    }
  }

  @Test
  fun unknownOrFinishedIntentIdCompletesNothing() = runTest {
    val harness = moduleHarness()
    try {
      val sheet = harness.module.paymentSheetIntentCreationResults.begin("req-sheet")
      val unknown = FakePromise()
      harness.module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_unknown", "requestId", "req-missing"),
        unknown,
      )
      assertThat(sheet.isCompleted).isFalse()
      assertThat(unknown.resolveCalls.awaitItem().value).isNull()
      unknown.ensureAllEventsConsumed()

      val first = FakePromise()
      harness.module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_sheet", "requestId", "req-sheet"),
        first,
      )
      assertThat(sheet.getCompleted().getString("clientSecret")).isEqualTo("pi_sheet")
      assertThat(first.resolveCalls.awaitItem().value).isNull()
      first.ensureAllEventsConsumed()

      val second = FakePromise()
      harness.module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_late", "requestId", "req-sheet"),
        second,
      )
      assertThat(sheet.getCompleted().getString("clientSecret")).isEqualTo("pi_sheet")
      assertThat(second.resolveCalls.awaitItem().value).isNull()
      second.ensureAllEventsConsumed()
    } finally {
      harness.release()
    }
  }

  @Test
  fun olderFlowControllerLoadGetsTheNewerLoadsPaymentOption() = runFlowLoads { manager, callbacks, controller ->
    val icon =
      BitmapDrawable(
        RuntimeEnvironment.getApplication().resources,
        Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
      )
    val paymentOption = mock(PaymentOption::class.java)
    Mockito.`when`(paymentOption.label).thenReturn("Visa •••• 4242")
    Mockito.`when`(paymentOption.icon()).thenReturn(icon)
    Mockito.`when`(controller.getPaymentOption()).thenReturn(paymentOption)

    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first"), first)
    manager.configure(flowArguments("pi_second_secret_second"), second)
    first.ensureAllEventsConsumed()

    // The first load's own callback never arrives.
    callbacks[1].onConfigured(true, null)
    val results = listOf(first, second).map { it.resolveCalls.awaitItem().value as ReadableMap }
    results.forEach {
      assertThat(it.hasKey("error")).isFalse()
      assertThat(it.getMap("paymentOption")?.getString("label")).isEqualTo("Visa •••• 4242")
    }
    // React Native can send a map to JavaScript only once.
    assertThat(results[0]).isNotSameInstanceAs(results[1])
    assertThat(results[0].getMap("paymentOption")).isNotSameInstanceAs(results[1].getMap("paymentOption"))
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
  }

  @Test
  fun olderFlowControllerLoadGetsTheNewerLoadsError() = runFlowLoads { manager, callbacks, _ ->
    val loaded = FakePromise()
    manager.configure(flowArguments("pi_loaded_secret_loaded"), loaded)
    callbacks[0].onConfigured(true, null)
    loaded.resolveCalls.awaitItem()

    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first"), first)
    manager.configure(flowArguments("pi_second_secret_second"), second)
    callbacks[2].onConfigured(false, IllegalStateException("configure failed"))

    listOf(first, second).forEach {
      assertThat(errorMessage(it)).isEqualTo("configure failed")
      it.ensureAllEventsConsumed()
    }
    assertThat(loadedSecret(manager)).isEqualTo("pi_loaded_secret_loaded")
  }

  @Test
  fun aLoadWithAnotherSheetIdAnswersTheWaitingLoadAtOnce() = runFlowLoads { manager, callbacks, _ ->
    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first", "sheet-a"), first)
    manager.configure(flowArguments("pi_second_secret_second", "sheet-b"), second)

    assertThat(errorMessage(first))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    second.ensureAllEventsConsumed()

    callbacks[1].onConfigured(true, null)
    assertThat((second.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")

    callbacks[0].onConfigured(true, null)
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")
  }

  @Test
  fun aRootLoadAndALoadWithASheetIdAnswerEachOtherAtOnce() = runFlowLoads { manager, callbacks, _ ->
    val root = FakePromise()
    val named = FakePromise()
    manager.configure(flowArguments("pi_root_secret_root"), root)
    manager.configure(flowArguments("pi_named_secret_named", "sheet-a"), named)

    assertThat(errorMessage(root))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    named.ensureAllEventsConsumed()
    callbacks[1].onConfigured(true, null)
    assertThat((named.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-a")

    val namedAgain = FakePromise()
    val rootAgain = FakePromise()
    manager.configure(flowArguments("pi_named_secret_again", "sheet-b"), namedAgain)
    manager.configure(flowArguments("pi_root_secret_again"), rootAgain)
    assertThat(errorMessage(namedAgain))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    callbacks[3].onConfigured(true, null)
    assertThat((rootAgain.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
    assertThat(manager.loadedSheetId).isNull()
  }

  @Test
  fun theSameSheetIdTwiceWaitsForTheNewestAnswer() = runFlowLoads { manager, callbacks, _ ->
    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first", "sheet-a"), first)
    manager.configure(flowArguments("pi_second_secret_second", "sheet-a"), second)
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()

    callbacks[1].onConfigured(true, null)
    listOf(first, second).forEach {
      assertThat((it.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
      it.ensureAllEventsConsumed()
    }
    assertThat(manager.loadedSheetId).isEqualTo("sheet-a")
    assertThat(loadedSecret(manager)).isEqualTo("pi_second_secret_second")
  }

  @Test
  fun aNewerLoadThatFailsLeavesTheReplacedLoadWithTheCanceledError() = runFlowLoads { manager, callbacks, _ ->
    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first", "sheet-a"), first)
    manager.configure(flowArguments("pi_second_secret_second", "sheet-b"), second)
    assertThat(errorMessage(first))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")

    callbacks[1].onConfigured(false, IllegalStateException("configure failed"))
    assertThat(errorMessage(second)).isEqualTo("configure failed")
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
  }

  @Test
  fun aPaymentSheetLoadWithAnotherSheetIdAnswersAWaitingFlowControllerLoad() = runFlowLoads { manager, callbacks, _ ->
    val flow = FakePromise()
    val sheet = FakePromise()
    manager.configure(flowArguments("pi_flow_secret_flow", "sheet-a"), flow)
    manager.configure(
      JavaOnlyMap.of(
        "merchantDisplayName", "Promise test",
        "paymentIntentClientSecret", "pi_test_secret_test",
        "sheetId", "sheet-b",
      ),
      sheet,
    )
    assertThat(errorMessage(flow))
      .isEqualTo("The Payment Sheet load was canceled. Load the sheet again.")
    assertThat((sheet.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()

    callbacks.single().onConfigured(true, null)
    flow.ensureAllEventsConsumed()
    sheet.ensureAllEventsConsumed()
    assertThat(manager.loadedSheetId).isEqualTo("sheet-b")
    assertThat(ReflectionHelpers.getField<PaymentSheet?>(manager, "paymentSheet")).isNotNull()
  }

  @Test
  fun everyOlderFlowControllerLoadGetsTheNewestLoadsAnswer() = runFlowLoads { manager, callbacks, _ ->
    val loads = List(3) { FakePromise() }
    loads.forEachIndexed { index, load -> manager.configure(flowArguments("pi_${index}_secret_$index"), load) }

    callbacks[1].onConfigured(false, IllegalStateException("configure failed"))
    loads.forEach { it.ensureAllEventsConsumed() }

    callbacks[2].onConfigured(true, null)
    loads.forEach {
      assertThat((it.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
      it.ensureAllEventsConsumed()
    }
    assertThat(loadedSecret(manager)).isEqualTo("pi_2_secret_2")
  }

  @Test
  fun olderFlowControllerCallbackNeverReplacesTheNewerLoad() = runFlowLoads { manager, callbacks, _ ->
    val first = FakePromise()
    val second = FakePromise()
    manager.configure(flowArguments("pi_first_secret_first"), first)
    manager.configure(flowArguments("pi_second_secret_second"), second)

    callbacks[0].onConfigured(true, null)
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
    assertThat(loadedSecret(manager)).isNull()

    callbacks[1].onConfigured(true, null)
    listOf(first, second).forEach { it.resolveCalls.awaitItem() }

    callbacks[0].onConfigured(true, null)
    first.ensureAllEventsConsumed()
    second.ensureAllEventsConsumed()
    assertThat(loadedSecret(manager)).isEqualTo("pi_second_secret_second")
  }

  @Test
  fun paymentSheetLoadAnswersAWaitingFlowControllerLoad() = runFlowLoads { manager, callbacks, _ ->
    val flow = FakePromise()
    val sheet = FakePromise()
    manager.configure(flowArguments("pi_flow_secret_flow"), flow)
    manager.configure(sheetArguments(), sheet)
    val results = listOf(flow, sheet).map { it.resolveCalls.awaitItem().value as ReadableMap }
    results.forEach { assertThat(it.hasKey("error")).isFalse() }
    assertThat(results[0]).isNotSameInstanceAs(results[1])

    callbacks.single().onConfigured(true, null)
    flow.ensureAllEventsConsumed()
    sheet.ensureAllEventsConsumed()
    assertThat(loadedSecret(manager)).isEqualTo("pi_test_secret_test")
    assertThat(ReflectionHelpers.getField<PaymentSheet?>(manager, "paymentSheet")).isNotNull()
  }

  @Test
  fun failedFlowControllerLoadsKeepALoadedPaymentSheet() = runFlowLoads { manager, callbacks, _ ->
    val sheet = FakePromise()
    manager.configure(sheetArguments(), sheet)
    sheet.resolveCalls.awaitItem()

    val loads = List(2) { FakePromise() }
    loads.forEach { manager.configure(flowArguments("pi_flow_secret_flow"), it) }
    callbacks[1].onConfigured(false, IllegalStateException("configure failed"))
    loads.forEach { assertThat(errorMessage(it)).isEqualTo("configure failed") }
    assertThat(loadedSecret(manager)).isEqualTo("pi_test_secret_test")
    assertThat(ReflectionHelpers.getField<PaymentSheet?>(manager, "paymentSheet")).isNotNull()
  }

  @Test
  fun invalidLoadLeavesAWaitingFlowControllerLoadAlone() = runFlowLoads { manager, callbacks, _ ->
    val waiting = FakePromise()
    val invalid = FakePromise()
    manager.configure(flowArguments("pi_waiting_secret_waiting"), waiting)
    manager.configure(flowArguments(""), invalid)
    assertThat(errorMessage(invalid)).contains("paymentIntentClientSecret")
    waiting.ensureAllEventsConsumed()

    callbacks.single().onConfigured(true, null)
    assertThat((waiting.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
    waiting.ensureAllEventsConsumed()
    invalid.ensureAllEventsConsumed()
  }

  @Test
  fun destroySettlesEveryWaitingFlowControllerLoad() = runFlowLoads { manager, callbacks, _ ->
    val loads = List(3) { FakePromise() }
    loads.forEach { manager.configure(flowArguments("pi_open_secret_open"), it) }

    manager.destroy()
    shadowOf(Looper.getMainLooper()).idle()
    val missingInit = PaymentSheetManager.createMissingInitError().getMap("error")?.getString("message")
    loads.forEach { assertThat(errorMessage(it)).isEqualTo(missingInit) }

    callbacks.forEach { it.onConfigured(true, null) }
    loads.forEach { it.ensureAllEventsConsumed() }
  }

  @Test
  fun destroySettlesAnOpenFlowControllerLoad() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(flowArguments("pi_open_secret_open"), load)
      load.resolveCalls.expectNoEvents()

      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      val result = load.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")

      callbacks.single().onConfigured(true, null)
      load.ensureAllEventsConsumed()
    }
  }

  @Test
  fun presentAfterAHostChangeAndAnUnfinishedLoadResolvesFailed() = runManager { manager, activity ->
    val load = FakePromise()
    manager.configure(sheetArguments(), load)
    load.resolveCalls.awaitItem()

    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val nextActivity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      try {
        managerContext.onHostResume(nextActivity.get())
        manager.configure(flowArguments("pi_unfinished_secret_unfinished"), FakePromise())
        assertThat(callbacks).hasSize(1)

        val present = FakePromise()
        manager.present(present)
        shadowOf(Looper.getMainLooper()).idle()
        val result = present.resolveCalls.awaitItem().value as ReadableMap
        assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
        present.ensureAllEventsConsumed()
      } finally {
        managerContext.onHostResume(activity)
        nextActivity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun loadAfterTheHostIsGoneSettlesAnOpenConfirm() = loadWithAnOpenConfirm(finishHost = true)

  @Test
  fun loadFromAnotherActivityKeepsAnOpenConfirm() = loadWithAnOpenConfirm(finishHost = false)

  private fun loadWithAnOpenConfirm(finishHost: Boolean) = runManager { manager, activity ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(flowArguments("pi_host_secret_host"), load)
      callbacks.single().onConfigured(true, null)
      load.resolveCalls.awaitItem()
      load.ensureAllEventsConsumed()

      val confirm = FakePromise()
      manager.confirmPayment(confirm)
      confirm.resolveCalls.expectNoEvents()

      val nextActivity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      try {
        managerContext.onHostResume(nextActivity.get())
        if (finishHost) {
          activity.finish()
        }
        val reload = FakePromise()
        manager.configure(flowArguments("pi_host_secret_next"), reload)
        if (finishHost) {
          val confirmResult = confirm.resolveCalls.awaitItem().value as ReadableMap
          assertThat(confirmResult.getMap("error")?.getString("code")).isEqualTo("Failed")
          assertThat(confirmResult.getMap("error")?.getString("message"))
            .isEqualTo(PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE)
        }
        confirm.ensureAllEventsConsumed()
        callbacks.last().onConfigured(true, null)
        reload.resolveCalls.awaitItem()
        reload.ensureAllEventsConsumed()
        if (!finishHost) {
          // The other activity is gone, but it was never the confirm's host.
          nextActivity.get().finish()
          managerContext.onHostResume(activity)
          manager.configure(flowArguments("pi_host_secret_third"), FakePromise())
          confirm.ensureAllEventsConsumed()
        }
      } finally {
        managerContext.onHostResume(activity)
        nextActivity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun destroyBeforePostedConfigureSettlesFailed() = runTest {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    PaymentConfiguration.init(context, "pk_test_payment_sheet_promise")
    val module = StripePaymentsModule(context)
    try {
      val first = FakePromise()
      module.initPaymentSheet(sheetArguments(), first)
      shadowOf(Looper.getMainLooper()).idle()
      first.resolveCalls.awaitItem()
      first.ensureAllEventsConsumed()

      val second = FakePromise()
      module.initPaymentSheet(sheetArguments(), second)
      module.destroyPaymentSheetManager()
      shadowOf(Looper.getMainLooper()).idle()

      val result = second.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      second.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      activityController.pause().stop().destroy()
    }
  }

  @Test
  fun optionsTimeoutWithASelectedPaymentMethodDoesNotFailTheNextConfirm() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val constructorArgs = mutableListOf<List<Any?>>()
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, context ->
      constructorArgs.add(context.arguments())
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(flowArguments("pi_timeout_secret_timeout"), load)
      callbacks.single().onConfigured(true, null)
      load.resolveCalls.awaitItem()
      load.ensureAllEventsConsumed()

      ReflectionHelpers.setField(manager, "paymentSheetTimedOut", true)
      val optionCallback = constructorArgs.single()[1] as PaymentOptionResultCallback
      val paymentOption = mock(PaymentOption::class.java)
      val icon =
        BitmapDrawable(
          RuntimeEnvironment.getApplication().resources,
          Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
        )
      Mockito.`when`(paymentOption.label).thenReturn("Visa •••• 4242")
      Mockito.`when`(paymentOption.icon()).thenReturn(icon)
      val optionResult = mock(PaymentOptionResult::class.java)
      Mockito.`when`(optionResult.paymentOption).thenReturn(paymentOption)
      Mockito.`when`(optionResult.didCancel).thenReturn(false)
      optionCallback.onPaymentOptionResult(optionResult)
      shadowOf(Looper.getMainLooper()).idle()

      val confirm = FakePromise()
      manager.confirmPayment(confirm)
      val resultCallback = constructorArgs.single()[0] as PaymentSheetResultCallback
      resultCallback.onPaymentSheetResult(mock(PaymentSheetResult.Completed::class.java))
      shadowOf(Looper.getMainLooper()).idle()
      val confirmResult = confirm.resolveCalls.awaitItem().value as ReadableMap
      assertThat(confirmResult.hasKey("error")).isFalse()
      confirm.ensureAllEventsConsumed()
    }
  }

  @Test
  fun optionsTimeoutWithASelectedPaymentMethodReturnsTimeout() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val constructorArgs = mutableListOf<List<Any?>>()
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, context ->
      constructorArgs.add(context.arguments())
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val load = FakePromise()
      manager.configure(flowArguments("pi_timeout_secret_timeout"), load)
      callbacks.single().onConfigured(true, null)
      load.resolveCalls.awaitItem()
      load.ensureAllEventsConsumed()

      val present = FakePromise()
      manager.present(present)
      shadowOf(Looper.getMainLooper()).idle()
      ReflectionHelpers.setField(manager, "paymentSheetTimedOut", true)
      val optionCallback = constructorArgs.single()[1] as PaymentOptionResultCallback
      val paymentOption = mock(PaymentOption::class.java)
      val icon =
        BitmapDrawable(
          RuntimeEnvironment.getApplication().resources,
          Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888),
        )
      Mockito.`when`(paymentOption.label).thenReturn("Visa •••• 4242")
      Mockito.`when`(paymentOption.icon()).thenReturn(icon)
      val optionResult = mock(PaymentOptionResult::class.java)
      Mockito.`when`(optionResult.paymentOption).thenReturn(paymentOption)
      Mockito.`when`(optionResult.didCancel).thenReturn(true)
      optionCallback.onPaymentOptionResult(optionResult)
      shadowOf(Looper.getMainLooper()).idle()

      val presentResult = present.resolveCalls.awaitItem().value as ReadableMap
      val error = presentResult.getMap("error")
      assertThat(error?.getString("code")).isEqualTo("Timeout")
      present.ensureAllEventsConsumed()
    }
  }

  @Test
  fun paymentOptionIconFailureStillReturnsTheLabel() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val constructorArgs = mutableListOf<List<Any?>>()
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, context ->
      constructorArgs.add(context.arguments())
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val paymentOption = mock(PaymentOption::class.java)
      Mockito.`when`(paymentOption.label).thenReturn("Visa •••• 4242")
      Mockito.`when`(paymentOption.icon()).thenThrow(IllegalStateException("icon"))
      Mockito.`when`(controller.getPaymentOption()).thenReturn(paymentOption)

      val load = FakePromise()
      manager.configure(flowArguments("pi_icon_secret_iconfail"), load)
      callbacks.single().onConfigured(true, null)
      shadowOf(Looper.getMainLooper()).idle()
      Thread.sleep(200)
      shadowOf(Looper.getMainLooper()).idle()
      val loadResult = load.resolveCalls.awaitItem().value as ReadableMap
      assertThat(loadResult.hasKey("error")).isFalse()
      assertThat(loadResult.getMap("paymentOption")?.getString("label")).isEqualTo("Visa •••• 4242")
      assertThat(loadResult.getMap("paymentOption")?.getString("image")).isEqualTo("")
      load.ensureAllEventsConsumed()

      val present = FakePromise()
      manager.present(present)
      shadowOf(Looper.getMainLooper()).idle()
      val optionCallback = constructorArgs.single()[1] as PaymentOptionResultCallback
      val optionResult = mock(PaymentOptionResult::class.java)
      Mockito.`when`(optionResult.paymentOption).thenReturn(paymentOption)
      Mockito.`when`(optionResult.didCancel).thenReturn(false)
      optionCallback.onPaymentOptionResult(optionResult)
      shadowOf(Looper.getMainLooper()).idle()
      Thread.sleep(200)
      shadowOf(Looper.getMainLooper()).idle()

      val presentResult = present.resolveCalls.awaitItem().value as ReadableMap
      assertThat(presentResult.hasKey("error")).isFalse()
      assertThat(presentResult.getMap("paymentOption")?.getString("label")).isEqualTo("Visa •••• 4242")
      assertThat(presentResult.getMap("paymentOption")?.getString("image")).isEqualTo("")
      assertThat(presentResult.getBoolean("didCancel")).isFalse()
      present.ensureAllEventsConsumed()
    }
  }

  @Test
  fun paymentSheetConfirmEventsCarryPaymentSheetSource() = runTest {
    val harness = confirmEventHarness()
    try {
      val paymentMethod =
        PaymentMethod.Builder().setId("pm_sheet").setType(PaymentMethod.Type.Card).build()
      paymentSheetIntentCreationCallback(harness.context).onCreateIntent(paymentMethod, false)
      assertThat(harness.confirmPayloads.single().getString("requestId")).isNotEmpty()
      assertThat(harness.confirmPayloads.single().getString("source")).isEqualTo("paymentSheet")

      paymentSheetConfirmationTokenCreationCallback(harness.context)
        .onCreateIntent(mock(ConfirmationToken::class.java))
      assertThat(harness.tokenPayloads.single().getString("requestId")).isNotEmpty()
      assertThat(harness.tokenPayloads.single().getString("source")).isEqualTo("paymentSheet")
    } finally {
      harness.release()
    }
  }

  @Test
  fun failedFlowControllerLoadLeavesThePreviousSecrets() = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use {
      val first = FakePromise()
      manager.configure(flowArguments("pi_kept_secret_kept"), first)
      callbacks.single().onConfigured(true, null)
      first.resolveCalls.awaitItem()
      first.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
        .isEqualTo("pi_kept_secret_kept")

      val failed = FakePromise()
      manager.configure(flowArguments("pi_failed_secret_failed"), failed)
      callbacks.last().onConfigured(false, IllegalStateException("configure failed"))
      val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
      assertThat(failedResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      failed.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
        .isEqualTo("pi_kept_secret_kept")
    }
  }

  private val initPromises = mutableListOf<FakePromise>()
  private lateinit var managerContext: BridgeReactContext

  private fun runManager(block: suspend (PaymentSheetManager, FragmentActivity) -> Unit) =
    runTest {
      val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      managerContext = context
      context.onHostResume(activityController.get())
      PaymentConfiguration.init(context, "pk_test_payment_sheet_promise")
      val manager = PaymentSheetManager(context, sheetArguments(), FakePromise())
      try {
        block(manager, activityController.get())
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        context.onHostPause()
        context.onHostDestroy()
        context.destroy()
        activityController.pause().stop().destroy()
        initPromises.clear()
      }
    }

  private fun runFlowLoads(
    block: suspend (
      PaymentSheetManager,
      List<PaymentSheet.FlowController.ConfigCallback>,
      PaymentSheet.FlowController,
    ) -> Unit,
  ) = runManager { manager, _ ->
    val callbacks = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val controller = recordingFlowController(callbacks)
    val settings = withSettings().defaultAnswer(RETURNS_SELF)
    mockConstruction(PaymentSheet.FlowController.Builder::class.java, settings) { builder, _ ->
      Mockito.`when`(builder.build(any(FragmentActivity::class.java))).thenReturn(controller)
    }.use { block(manager, callbacks, controller) }
  }

  private suspend fun errorMessage(promise: FakePromise): String? =
    (promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("message")

  private fun loadedSecret(manager: PaymentSheetManager): String? =
    ReflectionHelpers.getField(manager, "paymentIntentClientSecret")

  private fun moduleHarness(): ModuleHarness {
    lateinit var module: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          if (nativeModuleInterface.isInstance(module)) {
            nativeModuleInterface.cast(module)
          } else {
            null
          }
      }
    module = StripePaymentsModule(context)
    return ModuleHarness(context, module)
  }

  private fun confirmEventHarness(): ConfirmEventHarness {
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(RuntimeEnvironment.getApplication())
    lateinit var module: StripePaymentsModule
    val confirmPayloads = mutableListOf<ReadableMap>()
    val tokenPayloads = mutableListOf<ReadableMap>()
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
                      tokenPayloads.add(payload)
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
    return ConfirmEventHarness(context, module, confirmPayloads, tokenPayloads)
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

  private fun <T> any(type: Class<T>): T = Mockito.any(type)

  private fun sheetArguments() =
    JavaOnlyMap.of(
      "merchantDisplayName", "Promise test",
      "paymentIntentClientSecret", "pi_test_secret_test",
    )

  private fun flowArguments(
    secret: String,
    sheetId: String? = null,
  ) = JavaOnlyMap.of(
    "merchantDisplayName", "Promise test",
    "customFlow", true,
    "paymentIntentClientSecret", secret,
  ).also { args ->
    if (sheetId != null) {
      args.putString("sheetId", sheetId)
    }
  }

  private class ModuleHarness(
    val context: BridgeReactContext,
    val module: StripePaymentsModule,
  ) {
    fun release() {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }

  private class ConfirmEventHarness(
    val context: BridgeReactContext,
    val module: StripePaymentsModule,
    val confirmPayloads: MutableList<ReadableMap>,
    val tokenPayloads: MutableList<ReadableMap>,
  ) {
    fun release() {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }
}
