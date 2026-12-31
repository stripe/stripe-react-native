package com.reactnativestripesdk

import android.os.Looper
import android.view.ContextThemeWrapper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.appregistry.AppRegistry
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.google.common.truth.Truth.assertThat
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class CustomPaymentMethodCallbackTest {
  @Test
  fun missingRequestIdResolvesAnErrorAndCompletesNothing() {
    val module = module()
    val pending = module.customPaymentMethodResults.begin("waiting")
    val promise = FakePromise()

    module.customPaymentMethodResultCallback(
      JavaOnlyMap.of("status", "completed"),
      promise,
    )

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    assertThat(resolved.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(resolved.getMap("error")?.getString("message"))
      .isEqualTo("Internal error: no custom payment method callback")
    assertThat(pending.isCompleted).isFalse()
    module.invalidate()
  }

  @Test
  fun unknownRequestIdResolvesAnErrorAndCompletesNothing() {
    val module = module()
    val pending = module.customPaymentMethodResults.begin("waiting")
    val promise = FakePromise()

    module.customPaymentMethodResultCallback(
      JavaOnlyMap.of("status", "completed", "requestId", "unknown"),
      promise,
    )

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    assertThat(resolved.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(pending.isCompleted).isFalse()
    module.invalidate()
  }

  @Test
  fun customPaymentMethodCallbacksCompleteInReverseOrder() =
    runBlocking {
      val module = module()
      val first = module.customPaymentMethodResults.begin("first")
      val second = module.customPaymentMethodResults.begin("second")

      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "canceled", "requestId", "second"),
        FakePromise(),
      )
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "completed", "requestId", "first"),
        FakePromise(),
      )

      assertThat(second.await().getString("status")).isEqualTo("canceled")
      assertThat(first.await().getString("status")).isEqualTo("completed")
      module.invalidate()
    }

  @Test
  fun teardownWhileWaitingFailsThePendingRequest() =
    runBlocking {
      val module = module()
      val pending = module.customPaymentMethodResults.begin("waiting")

      module.invalidate()

      val error = runCatching { pending.await() }.exceptionOrNull()
      assertThat(error).isInstanceOf(CallbackRegistryException::class.java)
      assertThat(error?.message).isEqualTo("Stripe SDK was invalidated.")
    }

  @Test
  fun invalidateSucceedsWhenTheContextOnlyVendsTheRootModule() =
    runBlocking {
      lateinit var created: StripeSdkModule
      val context =
        object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
          override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
            if (nativeModuleInterface.isInstance(created)) {
              nativeModuleInterface.cast(created)
            } else {
              null
            }
        }
      created = StripeSdkModule(context)
      val pending = created.customPaymentMethodResults.begin("waiting")

      created.invalidate()

      val error = runCatching { pending.await() }.exceptionOrNull()
      assertThat(error).isInstanceOf(CallbackRegistryException::class.java)
      assertThat(error?.message).isEqualTo("Stripe SDK was invalidated.")
    }

  @Test
  fun paymentSheetConfirmEventIncludesRequestId() {
    ConfirmEventFixture().use { fixture ->
      val manager = PaymentSheetManager(fixture.context, JavaOnlyMap(), FakePromise())
      try {
        manager.onConfirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_sheet", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        fixture.awaitConfirmEvent()
        assertThat(fixture.confirmEvent?.getString("requestId")).isNotEmpty()
        fixture.completeConfirm()
      } finally {
        manager.destroy()
        fixture.module.invalidate()
      }
    }
  }

  @Test
  fun embeddedConfirmEventIncludesRequestId() {
    ConfirmEventFixture().use { fixture ->
      val view = EmbeddedPaymentElementView(fixture.themedContext)
      try {
        view.confirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_embedded", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        fixture.awaitConfirmEvent()
        assertThat(fixture.confirmEvent?.getString("requestId")).isNotEmpty()
        fixture.completeConfirm()
      } finally {
        fixture.module.invalidate()
      }
    }
  }

  @Test
  fun rootCustomPaymentMethodResultCallbackCompletesPaymentsWaiter() =
    runBlocking {
      ConfirmEventFixture().use { fixture ->
        val pending = fixture.paymentsModule.customPaymentMethodResults.begin("waiting")

        fixture.module.customPaymentMethodResultCallback(
          JavaOnlyMap.of("status", "completed", "requestId", "waiting"),
          FakePromise(),
        )

        assertThat(pending.await().getString("status")).isEqualTo("completed")
        fixture.module.invalidate()
      }
    }

  @Test
  fun paymentsModuleInvalidateFailsPendingWaiter() =
    runBlocking {
      ConfirmEventFixture().use { fixture ->
        val pending = fixture.paymentsModule.customPaymentMethodResults.begin("waiting")

        fixture.paymentsModule.invalidate()

        val error = runCatching { pending.await() }.exceptionOrNull()
        assertThat(error).isInstanceOf(CallbackRegistryException::class.java)
        assertThat(error?.message).isEqualTo("Stripe SDK was invalidated.")
      }
    }

  private fun module(): StripeSdkModule =
    StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))

  private class ConfirmEventFixture : AutoCloseable {
    var confirmEvent: ReadableMap? = null
      private set

    val context: BridgeReactContext
    val module: StripeSdkModule
    val paymentsModule: StripePaymentsModule
    val themedContext: ThemedReactContext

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
      lateinit var createdModule: StripeSdkModule
      lateinit var createdPaymentsModule: StripePaymentsModule
      context =
        object : BridgeReactContext(app) {
          override fun hasActiveReactInstance(): Boolean = true

          override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
            when {
              nativeModuleInterface.isInstance(createdModule) ->
                nativeModuleInterface.cast(createdModule)
              nativeModuleInterface.isInstance(createdPaymentsModule) ->
                nativeModuleInterface.cast(createdPaymentsModule)
              else -> null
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
      createdModule = StripeSdkModule(context)
      createdPaymentsModule = StripePaymentsModule(context)
      module = createdModule
      paymentsModule = createdPaymentsModule
      val themed =
        ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
      themedContext = ThemedReactContext(context, themed, null, -1)
    }

    fun awaitConfirmEvent() {
      shadowOf(Looper.getMainLooper()).idle()
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(150))
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(confirmEvent).isNotNull()
    }

    fun completeConfirm() {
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
