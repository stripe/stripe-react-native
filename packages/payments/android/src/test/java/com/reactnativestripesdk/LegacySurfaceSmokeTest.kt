package com.reactnativestripesdk

import androidx.activity.ComponentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.checkout.CheckoutPaymentElementView
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class LegacySurfaceSmokeTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun movedSurfacesExecuteARealMethod() {
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val themed = ThemedReactContext(context, activity.get(), null, -1)
    val button = GooglePayButtonView(themed)
    button.setType(1)
    button.setAppearance(1)
    button.setBorderRadius(8)
    assertThat(stored(button, "borderRadius")).isEqualTo(8)

    val container = StripeContainerView(themed)
    container.setKeyboardShouldPersistTaps(false)
    assertThat(stored(container, "keyboardShouldPersistTapsValue")).isEqualTo(false)

    val form = FormCompleteEvent(
      1,
      2,
      mutableMapOf(
        "accountNumber" to "000123",
        "bsbNumber" to "000000",
        "email" to "ada@example.com",
        "name" to "Ada",
      ),
    )
    assertThat(form.eventName).isEqualTo("topCompleteAction")
    assertThat(eventData(form).getString("name")).isEqualTo("Ada")

    val focus = CardFocusChangeEvent(1, 2, "CardNumber")
    assertThat(focus.eventName).isEqualTo("topFocusChange")
    assertThat(eventData(focus).getString("focusedField")).isEqualTo("CardNumber")

    val payment = CheckoutPaymentElementView(themed)
    payment.setControllerId(null)
    var removed = false
    val observer = CheckoutPaymentElementView::class.java.getDeclaredField("removeObserver")
    observer.isAccessible = true
    val onRemove: () -> Unit = { removed = true }
    observer.set(payment, onRemove)
    payment.detach()
    assertThat(removed).isTrue()
    assertThat(observer.get(payment)).isNull()
  }

  private fun stored(target: Any, name: String): Any? {
    val field = target.javaClass.getDeclaredField(name)
    field.isAccessible = true
    return field.get(target)
  }

  private fun eventData(event: Any): ReadableMap {
    val method = event.javaClass.getDeclaredMethod("getEventData")
    method.isAccessible = true
    return method.invoke(event) as ReadableMap
  }
}
