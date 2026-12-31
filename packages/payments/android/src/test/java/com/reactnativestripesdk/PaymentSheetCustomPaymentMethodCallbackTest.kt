package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.appregistry.AppRegistry
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.google.common.truth.Truth.assertThat
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentsheet.PaymentSheet
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class PaymentSheetCustomPaymentMethodCallbackTest {
  @Test
  fun paymentSheetConfirmEventIncludesRequestId() {
    ConfirmEventFixture().use { fixture ->
      val manager = PaymentSheetManager(fixture.context, JavaOnlyMap(), FakePromise())
      try {
        manager.onConfirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_sheet", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        fixture.awaitPaymentSheetConfirmEvent()
        assertThat(fixture.confirmEvent?.getString("requestId")).isNotEmpty()
        fixture.completePaymentSheetConfirm()
      } finally {
        manager.destroy()
        fixture.module.invalidate()
      }
    }
  }

  private class ConfirmEventFixture : AutoCloseable {
    var confirmEvent: ReadableMap? = null
      private set

    val context: BridgeReactContext
    val module: StripePaymentsModule

    private val emitter =
      object : DeviceEventManagerModule.RCTDeviceEventEmitter {
        override fun emit(
          eventName: String,
          data: Any?,
        ) {
          if (eventName == "onCustomPaymentMethodConfirmHandlerCallback") {
            confirmEvent = data as ReadableMap
          }
        }
      }

    private val appRegistry =
      object : AppRegistry {
        override fun runApplication(
          appKey: String,
          appParameters: WritableMap,
        ) = Unit

        override fun unmountApplicationComponentAtRootTag(rootNodeTag: Int) = Unit

        override fun startHeadlessTask(
          taskId: Int,
          taskKey: String,
          data: WritableMap,
        ) = Unit
      }

    init {
      val app = RuntimeEnvironment.getApplication()
      DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
      lateinit var createdPaymentsModule: StripePaymentsModule
      context =
        object : BridgeReactContext(app) {
          override fun hasActiveReactInstance(): Boolean = true

          override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
            if (nativeModuleInterface.isInstance(createdPaymentsModule)) {
              nativeModuleInterface.cast(createdPaymentsModule)
            } else {
              null
            }

          override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
            requireNotNull(
              jsInterface.cast(
                when (jsInterface) {
                  DeviceEventManagerModule.RCTDeviceEventEmitter::class.java -> emitter
                  AppRegistry::class.java -> appRegistry
                  else -> error("Unexpected JS module $jsInterface")
                },
              ),
            )
        }
      createdPaymentsModule = StripePaymentsModule(context)
      module = createdPaymentsModule
    }

    fun awaitPaymentSheetConfirmEvent() {
      shadowOf(Looper.getMainLooper()).idle()
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(confirmEvent).isNotNull()
    }

    fun completePaymentSheetConfirm() {
      val requestId = confirmEvent?.getString("requestId") ?: return
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "canceled", "requestId", requestId),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
    }

    override fun close() {
      context.destroy()
    }
  }
}
