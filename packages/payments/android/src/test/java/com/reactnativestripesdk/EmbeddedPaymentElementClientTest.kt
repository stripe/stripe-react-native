package com.reactnativestripesdk

import android.view.ContextThemeWrapper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class EmbeddedPaymentElementClientTest {
  @Test
  fun aPassedClientReachesTheEmbeddedConfiguration() {
    val manager = EmbeddedPaymentElementViewManager()
    val configuration =
      manager.parseElementConfiguration(
        JavaOnlyMap.of(
          "merchantDisplayName", "Example",
          "client",
          JavaOnlyMap.of(
            "publishableKey", "pk_test_passed_embedded",
            "stripeAccountId", "acct_passed_embedded",
          ),
        ),
        RuntimeEnvironment.getApplication(),
      )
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
    assertThat(publishableKey).isEqualTo("pk_test_passed_embedded")
    assertThat(stripeAccountId).isEqualTo("acct_passed_embedded")
  }

  @Test
  fun noClientLeavesTheEmbeddedApiConfigurationUnset() {
    val manager = EmbeddedPaymentElementViewManager()
    val configuration =
      manager.parseElementConfiguration(
        JavaOnlyMap.of("merchantDisplayName", "Example"),
        RuntimeEnvironment.getApplication(),
      )
    val apiConfiguration =
      configuration.javaClass.methods
        .first { it.name.startsWith("getApiConfiguration") }
        .invoke(configuration)
    assertThat(apiConfiguration).isNull()
  }

  @Test
  fun aPaymentsViewSendsNothingToTheOldEmitterAndPutsSheetIdOnConfirmRequests() {
    val fixture = emitterFixture()
    try {
      val manager = EmbeddedPaymentElementViewManager()
      manager.setConfiguration(
        fixture.view,
        DynamicFromObject(
          JavaOnlyMap.of(
            "merchantDisplayName", "Example",
            "confirmSurfaceId", "embedded-1",
            "paymentsTypedEvents", true,
          ),
        ),
      )
      val confirmParams = confirmRequestParams(fixture.view, "req-confirm")
      val tokenParams = confirmRequestParams(fixture.view, "req-token")
      val customParams = JavaOnlyMap.of("requestId", "req-custom")
      val failures =
        fireEveryEmbeddedEvent(fixture.view, confirmParams, tokenParams, customParams)
      // Typed TurboModule emit cannot deliver in these unit tests: CxxCallbackImpl
      // is unset, so emitOn* throws. The old emitter must still receive nothing.
      // sheetId is written by the view's emitEmbeddedConfirm path before that throw.
      assertThat(failures).hasSize(9)
      failures.forEach { error ->
        assertThat(rootCause(error)).isInstanceOf(NullPointerException::class.java)
      }
      assertThat(fixture.oldEvents).isEmpty()
      assertThat(confirmParams.getString("sheetId")).isEqualTo("embedded-1")
      assertThat(confirmParams.hasKey("confirmSurfaceId")).isFalse()
      assertThat(tokenParams.getString("sheetId")).isEqualTo("embedded-1")
      assertThat(tokenParams.hasKey("confirmSurfaceId")).isFalse()
      assertThat(customParams.getString("sheetId")).isEqualTo("embedded-1")
      assertThat(customParams.hasKey("confirmSurfaceId")).isFalse()
    } finally {
      fixture.close()
    }
  }

  @Test
  fun aTypedEventsViewWithoutASurfaceIdStillUsesTheTypedEmitter() {
    val fixture = emitterFixture()
    try {
      val manager = EmbeddedPaymentElementViewManager()
      manager.setConfiguration(
        fixture.view,
        DynamicFromObject(
          JavaOnlyMap.of(
            "merchantDisplayName", "Example",
            "paymentsTypedEvents", true,
          ),
        ),
      )
      val confirmParams = confirmRequestParams(fixture.view, "req-confirm")
      val tokenParams = confirmRequestParams(fixture.view, "req-token")
      val customParams = JavaOnlyMap.of("requestId", "req-custom")
      val failures =
        fireEveryEmbeddedEvent(fixture.view, confirmParams, tokenParams, customParams)
      assertThat(failures).hasSize(9)
      failures.forEach { error ->
        assertThat(rootCause(error)).isInstanceOf(NullPointerException::class.java)
      }
      assertThat(fixture.oldEvents).isEmpty()
      assertThat(confirmParams.getString("sheetId")).isEmpty()
      assertThat(tokenParams.getString("sheetId")).isEmpty()
      assertThat(customParams.getString("sheetId")).isEmpty()
    } finally {
      fixture.close()
    }
  }

  @Test
  fun anOldPackageViewSendsEveryEventOnlyToTheOldEmitter() {
    val fixture = emitterFixture()
    try {
      val manager = EmbeddedPaymentElementViewManager()
      manager.setConfiguration(
        fixture.view,
        DynamicFromObject(
          JavaOnlyMap.of(
            "merchantDisplayName", "Example",
            "confirmSurfaceId", "embedded-old",
          ),
        ),
      )
      fireEveryEmbeddedEvent(
        fixture.view,
        confirmRequestParams(fixture.view, "req-confirm"),
        confirmRequestParams(fixture.view, "req-token"),
        JavaOnlyMap.of("requestId", "req-custom").also { params ->
          fixture.view.confirmSurfaceId?.let { params.putString("confirmSurfaceId", it) }
        },
      )
      assertThat(fixture.oldEvents.map { it.first }).containsExactly(
        "embeddedPaymentElementLoadingFailed",
        "embeddedPaymentElementUpdateComplete",
        "embeddedPaymentElementDidUpdateHeight",
        "embeddedPaymentElementDidUpdatePaymentOption",
        "embeddedPaymentElementFormSheetConfirmComplete",
        "embeddedPaymentElementRowSelectionImmediateAction",
        "onConfirmHandlerCallback",
        "onConfirmationTokenHandlerCallback",
        "onCustomPaymentMethodConfirmHandlerCallback",
      )
      assertThat(fixture.typedEvents).isEmpty()
      fixture.oldEvents
        .filter { (name, _) ->
          name == "onConfirmHandlerCallback" ||
            name == "onConfirmationTokenHandlerCallback" ||
            name == "onCustomPaymentMethodConfirmHandlerCallback"
        }
        .forEach { (_, payload) ->
          assertThat(payload.getString("confirmSurfaceId")).isEqualTo("embedded-old")
          assertThat(payload.hasKey("sheetId")).isFalse()
        }
    } finally {
      fixture.close()
    }
  }

  private fun fireEveryEmbeddedEvent(
    view: EmbeddedPaymentElementView,
    confirmParams: JavaOnlyMap,
    tokenParams: JavaOnlyMap,
    customParams: JavaOnlyMap,
  ): List<Throwable> {
    val failures = mutableListOf<Throwable>()
    runCatching {
      view.reportConfigurationLoadingFailed(IllegalStateException("load failed"))
    }.onFailure(failures::add)
    callView(view, "emitUpdateCompleteEvent", JavaOnlyMap.of("status", "failed"))
      .onFailure(failures::add)
    runCatching {
      ReflectionHelpers.callInstanceMethod<Void>(
        view,
        "reportHeightChange",
        ReflectionHelpers.ClassParameter.from(java.lang.Float.TYPE, 12f),
      )
    }.onFailure(failures::add)
    callView(view, "emitPaymentOptionEvent", JavaOnlyMap.of("paymentOption", null))
      .onFailure(failures::add)
    callView(view, "emitConfirmCompleteEvent", JavaOnlyMap.of("status", "completed"))
      .onFailure(failures::add)
    runCatching {
      ReflectionHelpers.callInstanceMethod<Void>(view, "emitRowSelection")
    }.onFailure(failures::add)
    callView(view, "emitEmbeddedConfirmRequest", confirmParams).onFailure(failures::add)
    callView(view, "emitEmbeddedConfirmationTokenRequest", tokenParams)
      .onFailure(failures::add)
    callView(view, "emitEmbeddedCustomPaymentRequest", customParams)
      .onFailure(failures::add)
    return failures
  }

  private fun callView(
    view: EmbeddedPaymentElementView,
    method: String,
    params: WritableMap,
  ): Result<Void?> =
    runCatching {
      ReflectionHelpers.callInstanceMethod<Void>(
        view,
        method,
        ReflectionHelpers.ClassParameter.from(WritableMap::class.java, params),
      )
    }

  private fun rootCause(error: Throwable): Throwable {
    var current = error
    while (current.cause != null && current.cause !== current) {
      current = current.cause!!
    }
    return current
  }

  private fun confirmRequestParams(
    view: EmbeddedPaymentElementView,
    requestId: String,
  ): JavaOnlyMap {
    val params = JavaOnlyMap()
    ReflectionHelpers.callInstanceMethod<Void>(
      view,
      "stampConfirm",
      ReflectionHelpers.ClassParameter.from(WritableMap::class.java, params),
      ReflectionHelpers.ClassParameter.from(String::class.java, requestId),
    )
    return params
  }

  private class EmitterFixture(
    val view: EmbeddedPaymentElementView,
    val oldEvents: MutableList<Pair<String, ReadableMap>>,
    val typedEvents: MutableList<Pair<String, ReadableMap>>,
    private val bridgeContext: BridgeReactContext,
  ) {
    fun close() {
      bridgeContext.destroy()
    }
  }

  private fun emitterFixture(): EmitterFixture {
    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val oldEvents = mutableListOf<Pair<String, ReadableMap>>()
    val typedEvents = mutableListOf<Pair<String, ReadableMap>>()
    val oldNames =
      setOf(
        "embeddedPaymentElementLoadingFailed",
        "embeddedPaymentElementUpdateComplete",
        "embeddedPaymentElementDidUpdateHeight",
        "embeddedPaymentElementDidUpdatePaymentOption",
        "embeddedPaymentElementFormSheetConfirmComplete",
        "embeddedPaymentElementRowSelectionImmediateAction",
      )
    val typedNames =
      setOf(
        "onEmbeddedPaymentElementLoadingFailed",
        "onEmbeddedPaymentElementUpdateComplete",
        "onEmbeddedPaymentElementDidUpdateHeight",
        "onEmbeddedPaymentElementDidUpdatePaymentOption",
        "onEmbeddedPaymentElementConfirmComplete",
        "onEmbeddedPaymentElementRowSelectionImmediateAction",
      )
    val bridgeContext =
      object : BridgeReactContext(app) {
        override fun hasActiveReactInstance(): Boolean = true
        private val stripePaymentsModule by lazy {
          StripePaymentsModule(this).also { it.initialize() }
        }

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          nativeModuleInterface.cast(stripePaymentsModule)

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(
            jsInterface.cast(
              object : DeviceEventManagerModule.RCTDeviceEventEmitter {
                override fun emit(
                  eventName: String,
                  data: Any?,
                ) {
                  val payload = data as? ReadableMap ?: return
                  when {
                    eventName in oldNames -> oldEvents.add(eventName to payload)
                    eventName in typedNames -> typedEvents.add(eventName to payload)
                    eventName == "onConfirmHandlerCallback" ||
                      eventName == "onConfirmationTokenHandlerCallback" ||
                      eventName == "onCustomPaymentMethodConfirmHandlerCallback" -> {
                      if (payload.hasKey("sheetId")) {
                        typedEvents.add(eventName to payload)
                      } else {
                        oldEvents.add(eventName to payload)
                      }
                    }
                  }
                }
              },
            ),
          )
      }
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val view = EmbeddedPaymentElementView(ThemedReactContext(bridgeContext, themed, null, -1))
    return EmitterFixture(view, oldEvents, typedEvents, bridgeContext)
  }
}
