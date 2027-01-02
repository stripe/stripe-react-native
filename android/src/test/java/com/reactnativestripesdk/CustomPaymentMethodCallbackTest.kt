package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class CustomPaymentMethodCallbackTest {
  @Test
  fun invalidateSucceedsWhenTheContextOnlyVendsTheRootModule() {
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

    created.invalidate()
  }

  @Test
  fun paymentsCustomPaymentMethodResultCallbackCompletesPaymentsWaiter() =
    runBlocking {
      ConfirmEventFixture().use { fixture ->
        val pending = fixture.paymentsModule.customPaymentMethodResults.begin("waiting")

        fixture.paymentsModule.customPaymentMethodResultCallback(
          JavaOnlyMap.of("status", "completed", "requestId", "waiting"),
          FakePromise(),
        )

        assertThat(pending.await().getString("status")).isEqualTo("completed")
        fixture.module.invalidate()
      }
    }

  private class ConfirmEventFixture : AutoCloseable {
    val context: BridgeReactContext
    val module: StripeSdkModule
    val paymentsModule: StripePaymentsModule

    init {
      val app = RuntimeEnvironment.getApplication()
      lateinit var createdModule: StripeSdkModule
      lateinit var createdPaymentsModule: StripePaymentsModule
      context =
        object : BridgeReactContext(app) {
          override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
            when {
              nativeModuleInterface.isInstance(createdModule) ->
                nativeModuleInterface.cast(createdModule)
              nativeModuleInterface.isInstance(createdPaymentsModule) ->
                nativeModuleInterface.cast(createdPaymentsModule)
              else -> null
            }
        }
      createdModule = StripeSdkModule(context)
      createdPaymentsModule = StripePaymentsModule(context)
      module = createdModule
      paymentsModule = createdPaymentsModule
    }

    override fun close() {
      context.destroy()
    }
  }
}
