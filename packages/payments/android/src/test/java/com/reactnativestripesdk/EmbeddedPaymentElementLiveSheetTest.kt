package com.reactnativestripesdk

import android.os.Looper
import android.view.ContextThemeWrapper
import android.view.View
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.channels.Channel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.util.ReflectionHelpers
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class EmbeddedPaymentElementLiveSheetTest {
  @After
  fun tearDown() {
    LiveSheet.reset()
  }

  @Test
  fun delayedConfigureDoesNotOverwriteALaterUpdate() {
    val fixture = attachedEmbeddedFixture()
    try {
      fixture.view.configure(fixture.elementConfig, intent(1000))
      assertTrue(queuedCommands(fixture.view).isEmpty())

      fixture.root.removeView(fixture.holder)
      fixture.view.update(intent(2000))
      shadowOf(Looper.getMainLooper()).idle()
      shadowOf(Looper.getMainLooper())
        .idleFor(LiveSheet.EMBEDDED_LEAVE_WAIT_MS, TimeUnit.MILLISECONDS)

      val queued = queuedCommands(fixture.view)
      val amounts = queued.map { amountOf(intentOf(it)) }
      assertTrue("update must still be sent", queued.any { it.javaClass.simpleName == "Update" })
      assertEquals(2000L, amounts.last())
    } finally {
      fixture.close()
    }
  }

  @Test
  fun delayedConfigureDoesNotOverwriteALaterConfigure() {
    val fixture = attachedEmbeddedFixture()
    try {
      fixture.view.configure(fixture.elementConfig, intent(1000))
      assertTrue(queuedCommands(fixture.view).isEmpty())

      fixture.root.removeView(fixture.holder)
      fixture.view.configure(fixture.elementConfig, intent(2000))
      shadowOf(Looper.getMainLooper()).idle()
      shadowOf(Looper.getMainLooper())
        .idleFor(LiveSheet.EMBEDDED_LEAVE_WAIT_MS, TimeUnit.MILLISECONDS)

      val amounts = queuedCommands(fixture.view).map { amountOf(intentOf(it)) }
      assertEquals(2000L, amounts.last())
    } finally {
      fixture.close()
    }
  }

  @Test
  fun delayedUpdateDoesNotOverwriteALaterUpdate() {
    val fixture = attachedEmbeddedFixture()
    try {
      fixture.view.configure(fixture.elementConfig, intent(1000))
      fixture.view.update(intent(2000))
      fixture.root.removeView(fixture.holder)
      fixture.view.update(intent(3000))
      shadowOf(Looper.getMainLooper()).idle()
      shadowOf(Looper.getMainLooper())
        .idleFor(LiveSheet.EMBEDDED_LEAVE_WAIT_MS, TimeUnit.MILLISECONDS)

      val queued = queuedCommands(fixture.view)
      assertTrue(queued.any { it.javaClass.simpleName == "Update" })
      assertEquals(3000L, queued.map { amountOf(intentOf(it)) }.last())
    } finally {
      fixture.close()
    }
  }

  private fun attachedEmbeddedFixture(): AttachedEmbeddedFixture {
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val root = FrameLayout(activity.get())
    activity.get().setContentView(root)
    val holder = View(root.context)
    root.addView(holder)
    assertTrue(LiveSheet.tryTakeEmbedded(holder))

    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val bridgeContext =
      object : BridgeReactContext(app) {
        override fun hasActiveReactInstance(): Boolean = true
        private val stripePaymentsModule by lazy { StripePaymentsModule(this) }

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          nativeModuleInterface.cast(stripePaymentsModule)

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(
            jsInterface.cast(
              object : DeviceEventManagerModule.RCTDeviceEventEmitter {
                override fun emit(
                  eventName: String,
                  data: Any?,
                ) = Unit
              },
            ),
          )
      }
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val themedContext = ThemedReactContext(bridgeContext, themed, null, -1)
    val view = EmbeddedPaymentElementView(themedContext)
    val manager = EmbeddedPaymentElementViewManager()
    val elementConfig =
      manager.parseElementConfiguration(
        readableMapOf("merchantDisplayName" to "Test Merchant"),
        themedContext,
      )
    view.latestElementConfig = elementConfig
    view.latestIntentConfig = intent(1000)
    root.addView(view)
    return AttachedEmbeddedFixture(
      activity,
      root,
      holder,
      view,
      elementConfig,
      bridgeContext,
    )
  }

  private fun intent(amount: Int): PaymentSheet.IntentConfiguration =
    EmbeddedPaymentElementViewManager().parseIntentConfiguration(
      readableMapOf(
        "mode" to
          readableMapOf(
            "type" to "payment",
            "amount" to amount,
            "currencyCode" to "usd",
          ),
      ),
    )

  private class AttachedEmbeddedFixture(
    val activity: ActivityController<FragmentActivity>,
    val root: FrameLayout,
    val holder: View,
    val view: EmbeddedPaymentElementView,
    val elementConfig: com.stripe.android.paymentelement.EmbeddedPaymentElement.Configuration,
    private val bridgeContext: BridgeReactContext,
  ) {
    fun close() {
      root.removeView(view)
      bridgeContext.destroy()
      activity.destroy()
    }
  }
}

private fun queuedCommands(view: EmbeddedPaymentElementView): List<Any> {
  val events = ReflectionHelpers.getField<Channel<*>>(view, "events")
  val queued = mutableListOf<Any>()
  while (true) {
    val next = events.tryReceive().getOrNull() ?: break
    queued.add(next)
  }
  return queued
}

private fun intentOf(event: Any): PaymentSheet.IntentConfiguration =
  ReflectionHelpers.getField(event, "intentConfiguration")

@Suppress("UNCHECKED_CAST")
private fun <T> Any.field(name: String): T =
  javaClass.getDeclaredField(name).apply { isAccessible = true }.get(this) as T

private fun amountOf(config: PaymentSheet.IntentConfiguration): Long {
  val mode =
    config.field<PaymentSheet.IntentConfiguration.Mode?>("mode")
      as PaymentSheet.IntentConfiguration.Mode.Payment
  return mode.field("amount")
}
