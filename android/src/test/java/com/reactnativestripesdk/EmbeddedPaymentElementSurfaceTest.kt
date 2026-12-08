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
import com.stripe.android.model.ConfirmationToken
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.ConfirmCustomPaymentMethodCallback
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.CreateIntentResult
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.doAnswer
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
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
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

  private fun <T> any(type: Class<T>): T = org.mockito.Mockito.any(type)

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

  private fun surfaceHarness(): SurfaceHarness {
    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val rowPayloads = mutableListOf<ReadableMap>()
    val confirmPayloads = mutableListOf<ReadableMap>()
    val tokenPayloads = mutableListOf<ReadableMap>()
    val customPayloads = mutableListOf<ReadableMap>()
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
      sidePromises,
    )
  }

  private class SurfaceHarness(
    val bridge: BridgeReactContext,
    val module: StripePaymentsModule,
    val view: EmbeddedPaymentElementView,
    val rowPayloads: MutableList<ReadableMap>,
    val confirmPayloads: MutableList<ReadableMap>,
    val tokenPayloads: MutableList<ReadableMap>,
    val customPayloads: MutableList<ReadableMap>,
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
  }
}
