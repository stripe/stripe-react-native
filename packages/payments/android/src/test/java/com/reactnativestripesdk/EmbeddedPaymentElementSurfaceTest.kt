package com.reactnativestripesdk

import android.os.Bundle
import android.os.Looper
import android.view.ContextThemeWrapper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.testutils.shadows.ShadowArguments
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
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.yield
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
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@Suppress("LargeClass")
class EmbeddedPaymentElementSurfaceTest {
  @Test
  fun aSecondSurfaceIdOnTheSameViewIsIgnored() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.adoptConfirmSurface("surface-old")
      harness.view.adoptConfirmSurface("surface-new")

      assertThat(harness.view.confirmSurfaceId).isEqualTo("surface-old")
    } finally {
      harness.close()
    }
  }

  @Test
  fun droppingTheViewFailsItsWaiters() = runTest {
    val harness = surfaceHarness()
    try {
      val owned = harness.module.embeddedIntentCreationResults.begin("req-drop")
      val ownedToken = harness.module.embeddedConfirmationTokenCreationResults.begin("req-drop-token")
      val other = harness.module.embeddedConfirmationTokenCreationResults.begin("req-other")
      harness.view.confirmSurfaceId = "surface-drop"
      ReflectionHelpers.setField(harness.view, "intentConfirmRequestId", "req-drop")
      ReflectionHelpers.setField(harness.view, "confirmationTokenConfirmRequestId", "req-drop-token")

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
      assertThat(confirm.getString("requestId")).isNotEmpty()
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
          assertThat(startedCustomPaymentActivity()).isTrue()
          EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
          shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))

          assertThat(harness.customPayloads).isEmpty()
          assertInactive(results.single())
          verify(keepAwake.constructed().single()).stop()
          assertCustomPaymentActivityClosedOrFinishPending()

          shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))

          assertThat(harness.customPayloads).isEmpty()
          assertThat(results).hasSize(1)
          verify(keepAwake.constructed().single()).stop()
          assertCustomPaymentActivityClosedOrFinishPending()

          val other = harness.module.customPaymentMethodResults.begin("other-cpm")
          shadowOf(Looper.getMainLooper()).idle()
          assertThat(other.isCompleted).isFalse()
        }
      }
    } finally {
      ReflectionHelpers.setStaticField(
        CustomPaymentMethodActivity::class.java,
        "finishWhenStarted",
        false,
      )
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  @Config(
    shadows = [
      ShadowArguments::class,
      ShadowReactActivityDelegateSkippingNativeCreate::class,
    ],
  )
  fun finishCurrentBeforeStartClosesTheNextCustomPaymentMethodActivity() {
    CustomPaymentMethodActivity.prepareStart()
    try {
      CustomPaymentMethodActivity.finishCurrent()
      assertThat(
        ReflectionHelpers.getStaticField<Boolean>(
          CustomPaymentMethodActivity::class.java,
          "finishWhenStarted",
        ),
      ).isTrue()

      val started =
        Robolectric.buildActivity(CustomPaymentMethodActivity::class.java).create().start().get()
      assertThat(started.isFinishing || started.isDestroyed).isTrue()
    } finally {
      ReflectionHelpers.setStaticField(
        CustomPaymentMethodActivity::class.java,
        "finishWhenStarted",
        false,
      )
      ReflectionHelpers.setStaticField(
        CustomPaymentMethodActivity::class.java,
        "currentActivityRef",
        null,
      )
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
            JavaOnlyMap.of(
              "status",
              "completed",
              "requestId",
              harness.customPayloads.single().getString("requestId"),
            ),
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
  fun secondConfirmFailsWhileOneIsInProgress() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      harness.view.confirm()
      harness.view.confirm()

      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("failed" to "surface-live", "completed" to "surface-live")
        .inOrder()
      assertThat(harness.confirmCompletions.map { it.error })
        .containsExactly(CONFIRM_ALREADY_IN_PROGRESS, null)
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
    } finally {
      harness.close()
    }
  }

  @Test
  fun failedUpdateAnswersWithStatusAndMessage() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      invokeUpdateResult(harness.view, configureFailure("amount rejected"))

      assertThat(harness.updateCompletions.map { it.status to it.message })
        .containsExactly("failed" to "amount rejected")
      assertThat(harness.updateCompletions.single().confirmSurfaceId).isEqualTo("surface-live")
      assertThat(harness.loadingFailures.single().getString("failureKind")).isEqualTo("update")
    } finally {
      harness.close()
    }
  }

  @Test
  fun droppingTheViewLeavesAnOpenUpdateUnanswered() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      harness.view.update(paymentIntent())

      EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
      invokeUpdateResult(harness.view, configureFailure("late"))

      assertThat(harness.updateCompletions).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun lateConfirmResultAfterDropDoesNotAnswerTwice() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      harness.view.confirm()

      EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.error })
        .containsExactly("failed" to EMBEDDED_INACTIVE)
      assertThat(harness.confirmCompletions.single().confirmSurfaceId).isEqualTo("surface-live")
    } finally {
      harness.close()
    }
  }

  @Test
  fun liveConfigureFailureEmitsLoadingFailedForItsSurface() = runTest {
    val harness = surfaceHarness()
    try {
      harness.view.confirmSurfaceId = "surface-live"
      invokeConfigureResult(harness.view, configureFailure("configure failed"))

      assertThat(
        harness.loadingFailures.map {
          Triple(it.textOrNull("message"), it.textOrNull("confirmSurfaceId"), it.textOrNull("failureKind"))
        },
      ).containsExactly(Triple("configure failed", "surface-live", "configure"))
    } finally {
      harness.close()
    }
  }

  @Test
  fun rootConfirmCompletesWhenTheAnswerEchoesTheRequestId() = runTest {
    val harness = surfaceHarness()
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      val callback = composeCreateIntentCallback(harness, activity.get())
      val paymentMethod =
        PaymentMethod.Builder().setId("pm_root").setType(PaymentMethod.Type.Card).build()
      val result = callback.onCreateIntent(paymentMethod, false)

      assertThat(harness.view.confirmSurfaceId).isNull()
      assertThat(harness.confirmPayloads.single().hasKey("confirmSurfaceId")).isFalse()
      assertThat(harness.confirmPayloads.single().getString("requestId")).isNotEmpty()
      assertThat(result).isInstanceOf(CreateIntentResult.Success::class.java)
      assertThat(ReflectionHelpers.getField<String>(result, "clientSecret"))
        .isEqualTo("pi_surface_secret_surface")
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun rootSecondConfirmDoesNotEmitFailedToTheFirstCaller() = runTest {
    val harness = surfaceHarness()
    try {
      assertThat(harness.view.confirmSurfaceId).isNull()
      harness.view.confirm()
      harness.view.confirm()
      assertThat(harness.confirmCompletions).isEmpty()

      invokeConfirmResult(
        harness.view,
        mock(EmbeddedPaymentElement.Result.Completed::class.java),
      )

      assertThat(harness.confirmCompletions.map { it.status to it.confirmSurfaceId })
        .containsExactly("completed" to null)
      assertThat(harness.confirmCompletions.map { it.error }).containsExactly(null)
    } finally {
      harness.close()
    }
  }

  @Test
  fun droppingRootViewDuringConfirmFailsThatView() = runTest {
    val harness = surfaceHarness()
    try {
      assertThat(harness.view.confirmSurfaceId).isNull()
      harness.view.confirm()
      harness.view.update(paymentIntent())

      EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)

      assertThat(harness.confirmCompletions.map { it.status to it.error })
        .containsExactly("failed" to EMBEDDED_INACTIVE)
      assertThat(harness.confirmCompletions.single().confirmSurfaceId).isNull()
      assertThat(harness.updateCompletions).isEmpty()
    } finally {
      harness.close()
    }
  }

  @Test
  fun droppingRootViewFailsOnlyThatViewsIntentWaiter() = runTest {
    val harness = surfaceHarness(autoCompleteIntent = false)
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      harness.bridge.onHostResume(activity.get())
      harness.view.confirm()

      val callback = composeCreateIntentCallback(harness, activity.get())
      val paymentMethod =
        PaymentMethod.Builder().setId("pm_root_drop").setType(PaymentMethod.Type.Card).build()
      val createIntent = async { callback.onCreateIntent(paymentMethod, false) }
      val deadline = System.nanoTime() + 2_000_000_000L
      while (harness.confirmPayloads.isEmpty() && System.nanoTime() < deadline) {
        yield()
      }
      assertThat(harness.confirmPayloads).hasSize(1)

      val otherViewWaiter = harness.module.embeddedIntentCreationResults.begin("req-other-root")
      EmbeddedPaymentElementViewManager().onDropViewInstance(harness.view)
      val result = createIntent.await()

      assertThat(result).isInstanceOf(CreateIntentResult.Failure::class.java)
      val cause = ReflectionHelpers.getField<Exception>(result, "cause")
      assertThat(cause.message).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(ReflectionHelpers.getField<String>(result, "displayMessage")).isEqualTo(EMBEDDED_INACTIVE)
      assertThat(otherViewWaiter.isCompleted).isFalse()
      assertThat(harness.confirmCompletions.map { it.status to it.error })
        .containsExactly("failed" to EMBEDDED_INACTIVE)
    } finally {
      harness.close()
      if (!activity.get().isDestroyed) {
        activity.pause().stop().destroy()
      }
    }
  }

  @Test
  fun twoIntentWaitersKeepTheirOwnSecretWhenAnsweredOutOfOrderWithIds() = runTest {
    val harness = surfaceHarness()
    try {
      val first = harness.module.embeddedIntentCreationResults.begin("req-root-1")
      val second = harness.module.embeddedIntentCreationResults.begin("req-root-2")
      val secondPromise = FakePromise()
      val firstPromise = FakePromise()

      harness.module.intentCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "pi_second",
          "requestId",
          "req-root-2",
        ),
        secondPromise,
      )
      assertThat(second.isCompleted).isTrue()
      assertThat(second.getCompleted().getString("clientSecret")).isEqualTo("pi_second")
      assertThat(first.isCompleted).isFalse()
      assertThat(secondPromise.resolveCalls.awaitItem().value).isNull()
      secondPromise.ensureAllEventsConsumed()

      harness.module.intentCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "pi_first",
          "requestId",
          "req-root-1",
        ),
        firstPromise,
      )
      assertThat(first.isCompleted).isTrue()
      assertThat(first.getCompleted().getString("clientSecret")).isEqualTo("pi_first")
      assertThat(firstPromise.resolveCalls.awaitItem().value).isNull()
      firstPromise.ensureAllEventsConsumed()
    } finally {
      harness.close()
    }
  }

  @Test
  fun embeddedIntentAnswerDoesNotCompletePaymentSheet() = runTest {
    val harness = surfaceHarness()
    val manager = PaymentSheetManager(harness.bridge, JavaOnlyMap(), FakePromise())
    try {
      ReflectionHelpers.setField(harness.module, "paymentSheetManager", manager)
      val waiter = harness.module.embeddedIntentCreationResults.begin("req-embed")
      val promise = FakePromise()

      harness.module.intentCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "pi_embedded",
          "requestId",
          "req-embed",
        ),
        promise,
      )

      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("pi_embedded")
      assertThat(manager.paymentSheetIntentCreationCallback.isCompleted).isFalse()
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      harness.close()
    }
  }

  @Test
  fun intentAnswerWithoutRequestIdDoesNotCompleteEmbeddedWaiters() = runTest {
    val harness = surfaceHarness()
    val manager = PaymentSheetManager(harness.bridge, JavaOnlyMap(), FakePromise())
    try {
      ReflectionHelpers.setField(harness.module, "paymentSheetManager", manager)
      val first = harness.module.embeddedIntentCreationResults.begin("req-root-1")
      val second = harness.module.embeddedIntentCreationResults.begin("req-root-2")
      val promise = FakePromise()

      harness.module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_sheet"),
        promise,
      )

      assertThat(first.isCompleted).isFalse()
      assertThat(second.isCompleted).isFalse()
      assertThat(manager.paymentSheetIntentCreationCallback.isCompleted).isTrue()
      assertThat(manager.paymentSheetIntentCreationCallback.getCompleted().getString("clientSecret"))
        .isEqualTo("pi_sheet")
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      harness.close()
    }
  }

  @Test
  fun embeddedConfirmationTokenAnswerDoesNotCompletePaymentSheet() = runTest {
    val harness = surfaceHarness()
    val manager = PaymentSheetManager(harness.bridge, JavaOnlyMap(), FakePromise())
    try {
      ReflectionHelpers.setField(harness.module, "paymentSheetManager", manager)
      val waiter = harness.module.embeddedConfirmationTokenCreationResults.begin("req-token")
      val promise = FakePromise()

      harness.module.confirmationTokenCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "ct_embedded",
          "requestId",
          "req-token",
        ),
        promise,
      )

      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("ct_embedded")
      assertThat(manager.paymentSheetConfirmationTokenCreationCallback.isCompleted).isFalse()
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      harness.close()
    }
  }

  @Test
  fun confirmationTokenAnswerWithoutRequestIdDoesNotCompleteEmbeddedWaiters() = runTest {
    val harness = surfaceHarness()
    val manager = PaymentSheetManager(harness.bridge, JavaOnlyMap(), FakePromise())
    try {
      ReflectionHelpers.setField(harness.module, "paymentSheetManager", manager)
      val first = harness.module.embeddedConfirmationTokenCreationResults.begin("req-token-1")
      val second = harness.module.embeddedConfirmationTokenCreationResults.begin("req-token-2")
      val promise = FakePromise()

      harness.module.confirmationTokenCreationCallback(
        JavaOnlyMap.of("clientSecret", "ct_sheet"),
        promise,
      )

      assertThat(first.isCompleted).isFalse()
      assertThat(second.isCompleted).isFalse()
      assertThat(manager.paymentSheetConfirmationTokenCreationCallback.isCompleted).isTrue()
      assertThat(
        manager.paymentSheetConfirmationTokenCreationCallback.getCompleted().getString("clientSecret"),
      ).isEqualTo("ct_sheet")
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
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
    result: EmbeddedPaymentElement.ConfigureResult,
  ) {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod(
        "handleUpdateResult",
        EmbeddedPaymentElement.ConfigureResult::class.java,
      )
    method.isAccessible = true
    method.invoke(view, result)
  }

  private fun invokeConfigureResult(
    view: EmbeddedPaymentElementView,
    result: EmbeddedPaymentElement.ConfigureResult,
  ) {
    val method =
      EmbeddedPaymentElementView::class.java.getDeclaredMethod(
        "handleConfigureResult",
        EmbeddedPaymentElement.ConfigureResult::class.java,
      )
    method.isAccessible = true
    method.invoke(view, result)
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

  private fun startedCustomPaymentActivity(): Boolean {
    var intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
    while (intent != null) {
      if (intent.component?.className == CustomPaymentMethodActivity::class.java.name) {
        return true
      }
      intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
    }
    return false
  }

  private fun assertCustomPaymentActivityClosedOrFinishPending() {
    val current =
      ReflectionHelpers.getStaticField<java.lang.ref.WeakReference<CustomPaymentMethodActivity>?>(
        CustomPaymentMethodActivity::class.java,
        "currentActivityRef",
      )?.get()
    if (current != null) {
      assertThat(current.isFinishing || current.isDestroyed).isTrue()
      return
    }
    // Robolectric records startActivity without creating ReactActivity. A drop
    // before onStart must still request a finish so the activity closes later.
    assertThat(
      ReflectionHelpers.getStaticField<Boolean>(
        CustomPaymentMethodActivity::class.java,
        "finishWhenStarted",
      ),
    ).isTrue()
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
    try {
      deferred.getCompleted().getMap("error")?.getString("message")
    } catch (error: CallbackRegistryException) {
      error.message
    }

  private fun composeCreateIntentCallback(
    harness: SurfaceHarness,
    activity: FragmentActivity,
  ): CreateIntentCallback {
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
        activity.setContentView(harness.view)
        shadowOf(Looper.getMainLooper()).idle()
      }
    }
    return constructorArgs.single()[0] as CreateIntentCallback
  }

  private fun surfaceHarness(
    autoCompleteCustomPayment: Boolean = true,
    autoCompleteIntent: Boolean = true,
  ): SurfaceHarness {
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
                      if (!autoCompleteIntent) return
                      val promise = FakePromise()
                      sidePromises.add(promise)
                      val result =
                        JavaOnlyMap.of(
                          "clientSecret",
                          "pi_surface_secret_surface",
                          "requestId",
                          payload.getString("requestId"),
                        )
                      holder[0]!!.intentCreationCallback(result, promise)
                    }
                    "onConfirmationTokenHandlerCallback" -> {
                      tokenPayloads.add(payload)
                      if (!autoCompleteIntent) return
                      val promise = FakePromise()
                      sidePromises.add(promise)
                      val result =
                        JavaOnlyMap.of(
                          "clientSecret",
                          "pi_surface_secret_surface",
                          "requestId",
                          payload.getString("requestId"),
                        )
                      holder[0]!!.confirmationTokenCreationCallback(result, promise)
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
                          "requestId",
                          payload.getString("requestId"),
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
    )

  private fun ReadableMap.textOrNull(key: String): String? =
    if (hasKey(key) && !isNull(key)) getString(key) else null

  private data class SurfaceCompletion(
    val status: String?,
    val confirmSurfaceId: String?,
    val error: String?,
    val message: String?,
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
    const val EMBEDDED_INACTIVE =
    "This Embedded Payment Element is no longer active. " +
      "Check the PaymentIntent or SetupIntent status before retrying."
    const val CONFIRM_ALREADY_IN_PROGRESS = "A payment confirmation is already in progress."
  }
}

@Implements(ReactActivityDelegate::class)
class ShadowReactActivityDelegateSkippingNativeCreate {
  @Implementation
  fun onCreate(@Suppress("UNUSED_PARAMETER") savedInstanceState: Bundle?) {
    // ReactActivityDelegate.onCreate loads react_featureflagsjni, which this
    // unit-test process cannot load.
  }
}
