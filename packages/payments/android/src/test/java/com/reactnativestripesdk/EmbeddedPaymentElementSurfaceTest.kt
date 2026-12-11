package com.reactnativestripesdk

import android.os.Looper
import android.view.ContextThemeWrapper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.utils.KeepJsAwakeTask
import com.stripe.android.model.ConfirmationToken
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.ConfirmCustomPaymentMethodCallback
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentelement.CustomPaymentMethodResult
import com.stripe.android.paymentelement.CustomPaymentMethodResultHandler
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.CreateIntentResult
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.MockedStatic
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.doReturn
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.verify
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@Suppress("LargeClass")
class EmbeddedPaymentElementSurfaceTest {
  @Test
  fun replacingTheSurfaceFailsThePreviousWaiters() = runTest {
    val harness = surfaceHarness()
    try {
      val previousIntent = harness.module.beginIntentWaiter("req-old", "surface-old")
      val previousToken = harness.module.beginConfirmationTokenWaiter("req-token-old", "surface-old")
      val other = harness.module.beginIntentWaiter("req-other", "surface-other")
      harness.view.confirmSurfaceId = "surface-old"

      harness.view.adoptConfirmSurface("surface-new")

      assertThat(errorMessage(previousIntent)).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(errorMessage(previousToken)).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(other.isCompleted).isFalse()
      assertThat(harness.view.confirmSurfaceId).isEqualTo("surface-new")
    } finally {
      harness.close()
    }
  }

  @Test
  fun droppingTheViewFailsItsWaiters() = runTest {
    val harness = surfaceHarness()
    try {
      val owned = harness.module.beginIntentWaiter("req-drop", "surface-drop")
      val ownedToken = harness.module.beginConfirmationTokenWaiter("req-drop-token", "surface-drop")
      val other = harness.module.beginConfirmationTokenWaiter("req-other", "surface-other")
      harness.view.confirmSurfaceId = "surface-drop"

      EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)

      assertThat(errorMessage(owned)).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(errorMessage(ownedToken)).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(other.isCompleted).isFalse()
      assertThat(harness.view.confirmSurfaceId).isNull()
    } finally {
      harness.close()
    }
  }

  @Test
  @Suppress("LongMethod")
  fun rowSelectionConfirmHandlerAndCustomPaymentCarryTheSurfaceIds() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-embed-1"
      harness.view.rowSelectionBehaviorType.value = RowSelectionBehaviorType.ImmediateAction
      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())

      val constructorArgs = mutableListOf<List<Any?>>()
      val customCallbacks = mutableListOf<ConfirmCustomPaymentMethodCallback>()
      val rowBehaviors = mutableListOf<EmbeddedPaymentElement.RowSelectionBehavior>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { builder, context ->
          constructorArgs.add(context.arguments())
          doAnswer { invocation ->
            customCallbacks.add(invocation.getArgument(0))
            invocation.mock
          }.`when`(builder).confirmCustomPaymentMethodCallback(
            any(ConfirmCustomPaymentMethodCallback::class.java),
          )
          doAnswer { invocation ->
            rowBehaviors.add(invocation.getArgument(0))
            invocation.mock
          }.`when`(builder).rowSelectionBehavior(
            any(EmbeddedPaymentElement.RowSelectionBehavior::class.java),
          )
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      assertThat(constructorArgs).hasSize(1)
      val rowGetter =
        rowBehaviors.single().javaClass.methods.first { it.name == "getDidSelectPaymentOption" }
      rowGetter.isAccessible = true
      @Suppress("UNCHECKED_CAST")
      val onRowSelected = rowGetter.invoke(rowBehaviors.single()) as (EmbeddedPaymentElement) -> Unit
      onRowSelected(element)
      val row = harness.rowPayloads.single()
      assertThat(row.getString("confirmSurfaceId")).isEqualTo("surface-embed-1")

      val callback = constructorArgs.single()[0] as CreateIntentCallback
      val paymentMethod =
        PaymentMethod.Builder().setId("pm_surface").setType(PaymentMethod.Type.Card).build()
      callback.onCreateIntent(paymentMethod, true)
      val confirm = harness.confirmPayloads.single()
      assertThat(confirm.getString("confirmSurfaceId")).isEqualTo("surface-embed-1")
      assertThat(confirm.getString("confirmRequestId")).isNotEmpty()
      assertThat(confirm.getBoolean("shouldSavePaymentMethod")).isTrue()
      assertThat(confirm.getMap("paymentMethod")?.getString("id")).isEqualTo("pm_surface")

      val savedDelay = harness.view.customPaymentMethodInitDelayMs
      harness.view.customPaymentMethodInitDelayMs = 0L
      try {
        customCallbacks.single().onConfirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_surface", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        val deadline = System.nanoTime() + 2_000_000_000L
        while (harness.customPayloads.isEmpty() && System.nanoTime() < deadline) {
          shadowOf(Looper.getMainLooper()).idle()
          Thread.yield()
        }
      } finally {
        harness.view.customPaymentMethodInitDelayMs = savedDelay
      }
      val custom = harness.customPayloads.single()
      assertThat(custom.getString("confirmSurfaceId")).isEqualTo("surface-embed-1")
      assertThat(custom.getMap("customPaymentMethod")?.getString("id")).isEqualTo("cpmt_surface")
      for (promise in harness.sidePromises) {
        assertThat(promise.resolveCalls.awaitItem().value).isNull()
        promise.ensureAllEventsConsumed()
      }
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun confirmationTokenBuilderStampsTheSurfaceAndReturnsTheClientSecret() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-embed-1"
      harness.view.setUseConfirmationTokenCallback(true)
      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())

      val constructorArgs = mutableListOf<List<Any?>>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { _, context ->
          constructorArgs.add(context.arguments())
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      assertThat(constructorArgs).hasSize(1)
      val callback = constructorArgs.single()[0] as CreateIntentWithConfirmationTokenCallback
      val result = callback.onCreateIntent(mock(ConfirmationToken::class.java))

      assertThat(harness.tokenPayloads.single().getString("confirmSurfaceId")).isEqualTo("surface-embed-1")
      assertThat(result).isInstanceOf(CreateIntentResult.Success::class.java)
      assertThat(ReflectionHelpers.getField<String>(result, "clientSecret")).isEqualTo("pi_surface_secret_surface")
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun customPaymentConfirmReadsTheSurfaceWhenTheHandlerRuns() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-at-build"
      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())

      val customCallbacks = mutableListOf<ConfirmCustomPaymentMethodCallback>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { builder, _ ->
          doAnswer { invocation ->
            customCallbacks.add(invocation.getArgument(0))
            invocation.mock
          }.`when`(builder).confirmCustomPaymentMethodCallback(
            any(ConfirmCustomPaymentMethodCallback::class.java),
          )
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      harness.view.adoptConfirmSurface("surface-at-confirm")
      harness.view.customPaymentMethodInitDelayMs = 0L
      customCallbacks.single().onConfirmCustomPaymentMethod(
        PaymentSheet.CustomPaymentMethod("cpmt_surface", null as String?, false),
        PaymentMethod.BillingDetails(),
      )
      val deadline = System.nanoTime() + 2_000_000_000L
      while (harness.customPayloads.isEmpty() && System.nanoTime() < deadline) {
        shadowOf(Looper.getMainLooper()).idle()
        Thread.yield()
      }

      assertThat(harness.customPayloads.single().getString("confirmSurfaceId"))
        .isEqualTo("surface-at-confirm")
      for (promise in harness.sidePromises) {
        assertThat(promise.resolveCalls.awaitItem().value).isNull()
        promise.ensureAllEventsConsumed()
      }
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun inFlightCreateIntentAfterSurfaceHandoffFailsInactive() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.confirm()
      val submitted = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, submitted)).isTrue()

      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())
      val constructorArgs = mutableListOf<List<Any?>>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { _, context ->
          constructorArgs.add(context.arguments())
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      val callback = constructorArgs.single()[0] as CreateIntentCallback
      val paymentMethod =
        PaymentMethod.Builder().setId("pm_after_handoff").setType(PaymentMethod.Type.Card).build()
      val beforeHandoff = callback.onCreateIntent(paymentMethod, false)
      assertThat(beforeHandoff).isInstanceOf(CreateIntentResult.Success::class.java)
      assertThat(ReflectionHelpers.getField<String>(beforeHandoff, "clientSecret"))
        .isEqualTo("pi_surface_secret_surface")
      assertThat(harness.confirmPayloads.single().getString("confirmSurfaceId")).isEqualTo("surface-old")

      harness.view.adoptConfirmSurface("surface-new")
      val afterHandoff = callback.onCreateIntent(paymentMethod, false)

      assertThat(afterHandoff).isInstanceOf(CreateIntentResult.Failure::class.java)
      val cause = ReflectionHelpers.getField<Exception>(afterHandoff, "cause")
      assertThat(cause.message).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(ReflectionHelpers.getField<String>(afterHandoff, "displayMessage")).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(harness.confirmPayloads).hasSize(1)
      assertThat(harness.confirmPayloads.single().getString("confirmSurfaceId")).isEqualTo("surface-old")
      assertThat(harness.tokenPayloads).isEmpty()
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun inFlightConfirmationTokenAfterSurfaceHandoffFailsInactive() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.setUseConfirmationTokenCallback(true)
      harness.view.confirm()
      val submitted = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, submitted)).isTrue()

      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())
      val constructorArgs = mutableListOf<List<Any?>>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { _, context ->
          constructorArgs.add(context.arguments())
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      harness.view.adoptConfirmSurface("surface-new")
      val callback = constructorArgs.single()[0] as CreateIntentWithConfirmationTokenCallback
      val result = callback.onCreateIntent(mock(ConfirmationToken::class.java))

      assertThat(result).isInstanceOf(CreateIntentResult.Failure::class.java)
      val cause = ReflectionHelpers.getField<Exception>(result, "cause")
      assertThat(cause.message).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(ReflectionHelpers.getField<String>(result, "displayMessage")).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(harness.tokenPayloads).isEmpty()
      assertThat(harness.customPayloads).isEmpty()
      assertThat(harness.confirmPayloads).isEmpty()
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  @Suppress("LongMethod")
  fun inFlightCustomPaymentAfterSurfaceHandoffFailsInactive() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.confirm()
      val submitted = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, submitted)).isTrue()

      val element = mock(EmbeddedPaymentElement::class.java)
      org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())
      val customCallbacks = mutableListOf<ConfirmCustomPaymentMethodCallback>()
      EmbeddedPaymentElementKtxStub.compose(element) {
        mockConstruction(
          EmbeddedPaymentElement.Builder::class.java,
          withSettings().defaultAnswer(RETURNS_SELF),
        ) { builder, _ ->
          doAnswer { invocation ->
            customCallbacks.add(invocation.getArgument(0))
            invocation.mock
          }.`when`(builder).confirmCustomPaymentMethodCallback(
            any(ConfirmCustomPaymentMethodCallback::class.java),
          )
        }.use {
          activity.get().setContentView(harness.view)
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      harness.view.adoptConfirmSurface("surface-new")
      harness.view.customPaymentMethodInitDelayMs = 0L
      val results = mutableListOf<CustomPaymentMethodResult>()
      mockStatic(CustomPaymentMethodResultHandler::class.java).use { handler ->
        handler
          .`when`<Unit> {
            CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
              any(android.content.Context::class.java),
              any(CustomPaymentMethodResult::class.java),
            )
          }.thenAnswer { invocation ->
            results.add(invocation.getArgument(1))
            Unit
          }
        customCallbacks.single().onConfirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_after_handoff", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        repeat(8) {
          if (results.isNotEmpty()) return@repeat
          shadowOf(Looper.getMainLooper()).idle()
        }
      }

      val failed = results.single()
      assertThat(failed.javaClass.simpleName).isEqualTo("Failed")
      assertThat(ReflectionHelpers.getField<String>(failed, "displayMessage")).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(harness.customPayloads).isEmpty()
      assertThat(harness.tokenPayloads).isEmpty()
      assertThat(harness.confirmPayloads).isEmpty()
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun droppingWhileAwaitingJsFailsStripe() = runTest {
    val harness = surfaceHarness(autoCompleteCustomPayment = false)
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-drop"
      val callback = composeCustomPaymentCallback(harness, activity.get())
      harness.view.customPaymentMethodInitDelayMs = 0L
      val results = mutableListOf<CustomPaymentMethodResult>()
      mockConstruction(KeepJsAwakeTask::class.java).use { keepAwake ->
        recordCustomPaymentResults(results).use {
          confirmCustomPayment(callback)
          assertThat(harness.customPayloads.single().getString("confirmSurfaceId")).isEqualTo("surface-drop")

          EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
          shadowOf(Looper.getMainLooper()).idle()

          assertInactive(results.single())
          verify(keepAwake.constructed().single()).stop()
          assertThat(harness.customPayloads).hasSize(1)

          confirmCustomPayment(callback)
          shadowOf(Looper.getMainLooper()).idle()

          assertThat(results).hasSize(2)
          assertInactive(results[1])
          assertThat(harness.customPayloads).hasSize(1)
          assertThat(keepAwake.constructed()).hasSize(1)
        }
      }
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun droppingDuringCustomPaymentDelayFailsStripeAndEmitsNothing() = runTest {
    val harness = surfaceHarness(autoCompleteCustomPayment = false)
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-drop"
      val callback = composeCustomPaymentCallback(harness, activity.get())
      val results = mutableListOf<CustomPaymentMethodResult>()
      mockConstruction(KeepJsAwakeTask::class.java).use { keepAwake ->
        recordCustomPaymentResults(results).use {
          confirmCustomPayment(callback)
          EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
          shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))

          assertThat(harness.customPayloads).isEmpty()
          assertInactive(results.single())
          verify(keepAwake.constructed().single()).stop()

          shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))

          assertThat(harness.customPayloads).isEmpty()
          assertThat(results).hasSize(1)
          verify(keepAwake.constructed().single()).stop()

          val sheet =
            harness.module.prepareCustomPaymentMethodResult(
              StripePaymentsModule.ConfirmSurface.PAYMENT_SHEET,
              surfaceId = "sheet-1",
            )
          val other =
            harness.module.prepareCustomPaymentMethodResult(
              StripePaymentsModule.ConfirmSurface.EMBEDDED,
              surfaceId = "surface-other",
            )
          shadowOf(Looper.getMainLooper()).idle()
          assertThat(sheet.isCompleted).isFalse()
          assertThat(other.isCompleted).isFalse()
        }
      }
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun droppingAfterJsCompletedStillDeliversOneFailedResult() = runTest {
    val harness = surfaceHarness(autoCompleteCustomPayment = false)
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirmSurfaceId = "surface-drop"
      val callback = composeCustomPaymentCallback(harness, activity.get())
      harness.view.customPaymentMethodInitDelayMs = 0L
      val results = mutableListOf<CustomPaymentMethodResult>()
      mockConstruction(KeepJsAwakeTask::class.java).use {
        recordCustomPaymentResults(results).use {
          confirmCustomPayment(callback)
          assertThat(harness.customPayloads.single().getString("confirmSurfaceId")).isEqualTo("surface-drop")

          val promise = FakePromise()
          harness.module.customPaymentMethodResultCallback(
            JavaOnlyMap.of("status", "completed", "confirmSurfaceId", "surface-drop"),
            promise,
          )
          assertThat(promise.resolveCalls.awaitItem().value).isNull()
          EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
          shadowOf(Looper.getMainLooper()).idle()

          assertInactive(results.single())
        }
      }
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun secondConfirmDoesNotStayAheadOfTheInFlightResult() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      harness.view.confirm()
      val inFlight = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, inFlight)).isTrue()

      harness.view.confirm()
      val extra = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, extra)).isFalse()

      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-live", "completed" to "surface-live")
        .inOrder()
      assertThat(harness.confirmCompletions.map { it.error })
        .containsExactly(CONFIRM_ALREADY_IN_PROGRESS, null)
      assertThat(inFlightCounts(harness.view, "confirmCounts")).isEmpty()

      harness.view.adoptConfirmSurface("surface-next")

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-live", "completed" to "surface-live")
        .inOrder()
    } finally {
      harness.close()
    }
  }

  @Test
  fun laterConfirmDoesNotTakeAResultStillOwedToAnEarlierConfirm() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.confirm()
      val earlier = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, earlier)).isTrue()

      harness.view.adoptConfirmSurface("surface-new")
      harness.view.confirm()
      val later = takeSubmittedConfirm(harness.view)
      assertThat(invokeBeginConfirm(harness.view, later)).isFalse()

      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old", "failed" to "surface-new")
        .inOrder()
      assertThat(harness.confirmCompletions.map { it.error })
        .containsExactly(EMBEDDED_INACTIVE, CONFIRM_ALREADY_IN_PROGRESS)
      assertThat(inFlightCounts(harness.view, "confirmCounts")).isEmpty()

      harness.view.adoptConfirmSurface("surface-third")

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old", "failed" to "surface-new")
        .inOrder()
      assertThat(harness.confirmCompletions.map { it.error })
        .containsExactly(EMBEDDED_INACTIVE, CONFIRM_ALREADY_IN_PROGRESS)
    } finally {
      harness.close()
    }
  }

  @Test
  fun formSheetConfirmEmitsWhenNothingIsQueued() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-sheet"
      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("completed" to "surface-sheet")
      assertThat(inFlightCounts(harness.view, "confirmCounts")).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun formSheetConfirmFailureEmitsWhenNothingIsQueued() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-sheet"
      val failed = mock(EmbeddedPaymentElement.Result.Failed::class.java)
      org.mockito.Mockito.`when`(failed.error).thenReturn(IllegalStateException("card declined"))
      invokeConfirmResult(harness.view, failed)

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-sheet")
      assertThat(harness.confirmCompletions.map { it.error }).containsExactly("card declined")
      assertThat(inFlightCounts(harness.view, "confirmCounts")).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun staleConfirmCompletionDoesNotSettleTheNewSurface() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.confirm()
      val started = takeSubmittedConfirm(harness.view)
      assertThat(confirmSurfaceOf(started)).isEqualTo("surface-old")
      assertThat(invokeBeginConfirm(harness.view, started)).isTrue()

      harness.view.adoptConfirmSurface("surface-new")
      harness.view.confirm()
      assertThat(confirmSurfaceOf(takeSubmittedConfirm(harness.view))).isEqualTo("surface-new")

      invokeConfirmResult(harness.view, mock(EmbeddedPaymentElement.Result::class.java))

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old")
      assertThat(inFlightCounts(harness.view, "confirmCounts")["surface-new"]).isEqualTo(1)

      harness.view.adoptConfirmSurface("surface-third")

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old", "failed" to "surface-new")
        .inOrder()
      assertThat(harness.confirmCompletions.map { it.error })
        .containsExactly(EMBEDDED_INACTIVE, EMBEDDED_INACTIVE)
    } finally {
      harness.close()
    }
  }

  @Test
  fun staleUpdateCompletionDoesNotSettleTheNewSurface() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-old"
      harness.view.update(paymentIntent())
      val captured = ReflectionHelpers.getField<String>(takeEvent(harness.view), "confirmSurfaceId")
      assertThat(captured).isEqualTo("surface-old")

      harness.view.adoptConfirmSurface("surface-new")
      harness.view.update(paymentIntent())

      assertThat(
        invokeUpdateResult(
          harness.view,
          captured,
          mock(EmbeddedPaymentElement.ConfigureResult::class.java),
        ),
      ).isFalse()
      assertThat(harness.updateCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old")
      assertThat(harness.updateCompletions.single().updateRequestId).isNull()
      assertThat(inFlightUpdates(harness.view)).containsExactly("surface-new" to null)

      harness.view.adoptConfirmSurface("surface-third")

      assertThat(harness.updateCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-old", "failed" to "surface-new")
        .inOrder()
      assertThat(harness.updateCompletions.map { it.message })
        .containsExactly(EMBEDDED_INACTIVE, EMBEDDED_INACTIVE)
    } finally {
      harness.close()
    }
  }

  @Test
  fun overlappingUpdatesCompleteWithTheirOwnIds() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-a"
      harness.view.update(paymentIntent(), "update-a")
      harness.view.update(paymentIntent(), "update-b")
      val first = takeEvent(harness.view)
      val second = takeEvent(harness.view)
      assertThat(ReflectionHelpers.getField<String>(first, "updateRequestId")).isEqualTo("update-a")
      assertThat(ReflectionHelpers.getField<String>(second, "updateRequestId")).isEqualTo("update-b")

      assertThat(
        invokeUpdateResult(
          harness.view,
          "surface-a",
          mock(EmbeddedPaymentElement.ConfigureResult.Succeeded::class.java),
          "update-a",
        ),
      ).isTrue()
      assertThat(
        invokeUpdateResult(harness.view, "surface-a", configureFailure("configure failed"), "update-b"),
      ).isTrue()

      assertThat(harness.updateCompletions.map { Triple(it.status, it.confirmSurfaceId, it.updateRequestId) })
        .containsExactly(
          Triple("succeeded", "surface-a", "update-a"),
          Triple("failed", "surface-a", "update-b"),
        ).inOrder()
      assertThat(inFlightUpdates(harness.view)).isEmpty()
      assertThat(harness.loadingFailures.map { it.hasKey("updateRequestId") }).containsExactly(false)
    } finally {
      harness.close()
    }
  }

  @Test
  fun surfaceHandoffFailsEachInFlightUpdateWithItsOwnId() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-a"
      harness.view.update(paymentIntent(), "update-a")
      harness.view.update(paymentIntent(), "update-b")

      harness.view.adoptConfirmSurface("surface-b")

      assertThat(harness.updateCompletions.map { Triple(it.status, it.confirmSurfaceId, it.updateRequestId) })
        .containsExactly(
          Triple("failed", "surface-a", "update-a"),
          Triple("failed", "surface-a", "update-b"),
        ).inOrder()
      assertThat(harness.updateCompletions.map { it.message })
        .containsExactly(EMBEDDED_INACTIVE, EMBEDDED_INACTIVE)

      assertThat(
        invokeUpdateResult(harness.view, "surface-a", configureFailure("late"), "update-a"),
      ).isFalse()
      assertThat(harness.updateCompletions).hasSize(2)
      assertThat(harness.loadingFailures).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun staleConfigureFailureIsDropped() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      invokeConfigureResult(harness.view, "surface-old", configureFailure("configure failed"))

      assertThat(harness.loadingFailures).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun liveConfigureFailureEmitsLoadingFailedForItsSurface() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      invokeConfigureResult(harness.view, "surface-live", configureFailure("configure failed"))

      assertThat(
        harness.loadingFailures.map {
          Triple(it.textOrNull("message"), it.textOrNull("confirmSurfaceId"), it.textOrNull("failureKind"))
        },
      ).containsExactly(Triple("configure failed", "surface-live", "configure"))
    } finally {
      harness.close()
    }
  }

  private fun configureFailure(message: String): EmbeddedPaymentElement.ConfigureResult.Failed {
    val failed = mock(EmbeddedPaymentElement.ConfigureResult.Failed::class.java)
    doReturn(IllegalStateException(message)).`when`(failed).error
    return failed
  }

  private fun paymentIntent(): PaymentSheet.IntentConfiguration =
    PaymentSheet.IntentConfiguration(
      PaymentSheet.IntentConfiguration.Mode.Payment(
        1000L,
        "usd",
        PaymentSheet.IntentConfiguration.CaptureMethod.Automatic,
      ),
    )

  private fun takeEvent(view: EmbeddedPaymentElementView): Any {
    val events = ReflectionHelpers.getField<Channel<Any>>(view, "events")
    return events.tryReceive().getOrNull() ?: error("expected a queued embedded command")
  }

  private fun takeSubmittedConfirm(view: EmbeddedPaymentElementView): Any =
    ReflectionHelpers.getField(takeEvent(view), "submitted")

  private fun confirmSurfaceOf(submitted: Any): String? =
    ReflectionHelpers.getField(submitted, "confirmSurfaceId")

  private fun inFlightCounts(
    view: EmbeddedPaymentElementView,
    field: String,
  ): Map<*, *> = ReflectionHelpers.getField(view, field)

  private fun inFlightUpdates(view: EmbeddedPaymentElementView): List<Pair<String?, String?>> =
    ReflectionHelpers.getField<Map<*, *>>(view, "submittedUpdates").flatMap { (entry, count) ->
      List(count as Int) {
        ReflectionHelpers.getField<String?>(entry, "confirmSurfaceId") to
          ReflectionHelpers.getField<String?>(entry, "updateRequestId")
      }
    }

  private fun invokeBeginConfirm(
    view: EmbeddedPaymentElementView,
    submitted: Any,
  ): Boolean {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod("beginConfirm", submitted.javaClass)
    method.isAccessible = true
    return method.invoke(view, submitted) as Boolean
  }

  private fun invokeConfirmResult(
    view: EmbeddedPaymentElementView,
    result: EmbeddedPaymentElement.Result,
  ) {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod(
        "onEmbeddedConfirmResult",
        EmbeddedPaymentElement.Result::class.java,
      )
    method.isAccessible = true
    method.invoke(view, result)
  }

  private fun invokeUpdateResult(
    view: EmbeddedPaymentElementView,
    capturedSurfaceId: String?,
    result: EmbeddedPaymentElement.ConfigureResult,
    updateRequestId: String? = null,
  ): Boolean {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod(
        "handleUpdateResult",
        String::class.java,
        String::class.java,
        EmbeddedPaymentElement.ConfigureResult::class.java,
      )
    method.isAccessible = true
    return method.invoke(view, capturedSurfaceId, updateRequestId, result) as Boolean
  }

  private fun invokeConfigureResult(
    view: EmbeddedPaymentElementView,
    capturedSurfaceId: String?,
    result: EmbeddedPaymentElement.ConfigureResult,
  ) {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod(
        "handleConfigureResult",
        String::class.java,
        EmbeddedPaymentElement.ConfigureResult::class.java,
      )
    method.isAccessible = true
    method.invoke(view, capturedSurfaceId, result)
  }

  private fun <T> any(type: Class<T>): T = org.mockito.Mockito.any(type)

  private fun composeCustomPaymentCallback(
    harness: SurfaceHarness,
    activity: FragmentActivity,
  ): ConfirmCustomPaymentMethodCallback {
    val element = mock(EmbeddedPaymentElement::class.java)
    org.mockito.Mockito.`when`(element.paymentOption).thenReturn(hangingPaymentOptions())
    val customCallbacks = mutableListOf<ConfirmCustomPaymentMethodCallback>()
    EmbeddedPaymentElementKtxStub.compose(element) {
      mockConstruction(
        EmbeddedPaymentElement.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        doAnswer { invocation ->
          customCallbacks.add(invocation.getArgument(0))
          invocation.mock
        }.`when`(builder).confirmCustomPaymentMethodCallback(
          any(ConfirmCustomPaymentMethodCallback::class.java),
        )
      }.use {
        activity.setContentView(harness.view)
        shadowOf(Looper.getMainLooper()).idle()
      }
    }
    return customCallbacks.single()
  }

  private fun recordCustomPaymentResults(
    results: MutableList<CustomPaymentMethodResult>,
  ): MockedStatic<CustomPaymentMethodResultHandler> =
    mockStatic(CustomPaymentMethodResultHandler::class.java).also { handler ->
      handler
        .`when`<Unit> {
          CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
            any(android.content.Context::class.java),
            any(CustomPaymentMethodResult::class.java),
          )
        }.thenAnswer { invocation ->
          results.add(invocation.getArgument(1))
          Unit
        }
    }

  private fun confirmCustomPayment(callback: ConfirmCustomPaymentMethodCallback) {
    callback.onConfirmCustomPaymentMethod(
      PaymentSheet.CustomPaymentMethod("cpmt_drop", null as String?, false),
      PaymentMethod.BillingDetails(),
    )
  }

  private fun assertInactive(result: CustomPaymentMethodResult) {
    assertThat(result.javaClass.simpleName).isEqualTo("Failed")
    assertThat(ReflectionHelpers.getField<String>(result, "displayMessage")).isEqualTo(EMBEDDED_INACTIVE)
  }

  private fun hangingPaymentOptions(): StateFlow<EmbeddedPaymentElement.PaymentOptionDisplayData> =
    object : StateFlow<EmbeddedPaymentElement.PaymentOptionDisplayData> {
      override val replayCache: List<EmbeddedPaymentElement.PaymentOptionDisplayData> = emptyList()

      override val value: EmbeddedPaymentElement.PaymentOptionDisplayData
        get() = error("payment option is not read")

      override suspend fun collect(
        collector: FlowCollector<EmbeddedPaymentElement.PaymentOptionDisplayData>,
      ): Nothing = suspendCancellableCoroutine { }
    }

  private fun errorMessage(deferred: kotlinx.coroutines.CompletableDeferred<ReadableMap>): String? =
    (deferred.getCompleted() as ReadableMap).getMap("error")?.getString("message")

  private fun surfaceHarness(autoCompleteCustomPayment: Boolean = true): SurfaceHarness {
    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val rowPayloads = mutableListOf<ReadableMap>()
    val confirmPayloads = mutableListOf<ReadableMap>()
    val tokenPayloads = mutableListOf<ReadableMap>()
    val customPayloads = mutableListOf<ReadableMap>()
    val confirmCompletions = mutableListOf<SurfaceCompletion>()
    val updateCompletions = mutableListOf<SurfaceCompletion>()
    val loadingFailures = mutableListOf<ReadableMap>()
    val sidePromises = mutableListOf<FakePromise>()
    val holder = arrayOfNulls<StripePaymentsModule>(1)
    val bridge =
      object : BridgeReactContext(app) {
        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? {
          if (nativeModuleInterface != StripePaymentsModule::class.java) return null
          val current =
            holder[0] ?: StripePaymentsModule(this).also {
              it.initialize()
              holder[0] = it
            }
          return nativeModuleInterface.cast(current)
        }

        @Suppress("LongMethod")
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
                    "embeddedPaymentElementRowSelectionImmediateAction" -> rowPayloads.add(payload)
                    "embeddedPaymentElementFormSheetConfirmComplete" ->
                      confirmCompletions.add(surfaceCompletion(payload))
                    "embeddedPaymentElementUpdateComplete" ->
                      updateCompletions.add(surfaceCompletion(payload))
                    "embeddedPaymentElementLoadingFailed" -> loadingFailures.add(payload)
                    "onConfirmHandlerCallback" -> {
                      confirmPayloads.add(payload)
                      val promise = FakePromise()
                      sidePromises.add(promise)
                      holder[0]!!.intentCreationCallback(
                        JavaOnlyMap.of(
                          "clientSecret",
                          "pi_surface_secret_surface",
                          "confirmRequestId",
                          payload.getString("confirmRequestId"),
                        ),
                        promise,
                      )
                    }
                    "onConfirmationTokenHandlerCallback" -> {
                      tokenPayloads.add(payload)
                      val promise = FakePromise()
                      sidePromises.add(promise)
                      holder[0]!!.confirmationTokenCreationCallback(
                        JavaOnlyMap.of(
                          "clientSecret",
                          "pi_surface_secret_surface",
                          "confirmRequestId",
                          payload.getString("confirmRequestId"),
                        ),
                        promise,
                      )
                    }
                    "onCustomPaymentMethodConfirmHandlerCallback" -> {
                      customPayloads.add(payload)
                      if (!autoCompleteCustomPayment) return
                      val promise = FakePromise()
                      sidePromises.add(promise)
                      holder[0]!!.customPaymentMethodResultCallback(
                        JavaOnlyMap.of(
                          "status",
                          "completed",
                          "confirmSurfaceId",
                          payload.getString("confirmSurfaceId"),
                        ),
                        promise,
                      )
                    }
                  }
                }
              },
            ),
          )
        }
      }
    val module =
      holder[0] ?: StripePaymentsModule(bridge).also {
        it.initialize()
        holder[0] = it
      }
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val view = EmbeddedPaymentElementView(ThemedReactContext(bridge, themed, null, -1))
    return SurfaceHarness(
      bridge,
      module,
      view,
      rowPayloads,
      confirmPayloads,
      tokenPayloads,
      customPayloads,
      confirmCompletions,
      updateCompletions,
      loadingFailures,
      sidePromises,
    )
  }

  private fun surfaceCompletion(payload: ReadableMap): SurfaceCompletion =
    SurfaceCompletion(
      status = payload.textOrNull("status"),
      confirmSurfaceId = payload.textOrNull("confirmSurfaceId"),
      error = payload.textOrNull("error"),
      message = payload.textOrNull("message"),
      updateRequestId = payload.textOrNull("updateRequestId"),
    )

  private fun ReadableMap.textOrNull(key: String): String? =
    if (hasKey(key) && !isNull(key)) getString(key) else null

  private data class SurfaceCompletion(
    val status: String?,
    val confirmSurfaceId: String?,
    val error: String?,
    val message: String?,
    val updateRequestId: String?,
  )

  private class SurfaceHarness(
    val bridge: BridgeReactContext,
    val module: StripePaymentsModule,
    val view: EmbeddedPaymentElementView,
    val rowPayloads: MutableList<ReadableMap>,
    val confirmPayloads: MutableList<ReadableMap>,
    val tokenPayloads: MutableList<ReadableMap>,
    val customPayloads: MutableList<ReadableMap>,
    val confirmCompletions: MutableList<SurfaceCompletion>,
    val updateCompletions: MutableList<SurfaceCompletion>,
    val loadingFailures: MutableList<ReadableMap>,
    val sidePromises: MutableList<FakePromise>,
  ) {
    fun close() {
      view.handleOnDropViewInstance()
      module.invalidate()
      bridge.destroy()
    }
  }

  private companion object {
    const val EMBEDDED_INACTIVE = "This Embedded Payment Element is no longer active."
    const val CONFIRM_ALREADY_IN_PROGRESS = "A confirmation is already in progress."
  }
}
