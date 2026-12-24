package com.reactnativestripesdk.checkout

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.InternalComposeApi
import androidx.compose.runtime.currentComposer
import androidx.test.core.app.ApplicationProvider
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripesdk.StripeAbstractComposeView
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.elements.ExpressCheckoutElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import com.stripe.android.elements.ExpressCheckoutElement.Configuration.Appearance as ExpressAppearance
import com.stripe.android.elements.ExpressCheckoutElement.Configuration.GooglePayConfiguration as ExpressGooglePay
import com.stripe.android.elements.ExpressCheckoutElement.Configuration.LinkConfiguration as ExpressLink

@OptIn(CheckoutSessionPreview::class)
@RunWith(RobolectricTestRunner::class)
class ExpressCheckoutConfigurationMapperTest {
  private val context = ApplicationProvider.getApplicationContext<Context>()

  @Test
  fun `maps express configuration independently of payment element and ignores iOS options`() {
    val mapped = CheckoutConfigurationMapper.map(
      readableMapOf(
        "clientSecret" to "cs_test_secret",
        "paymentElement" to readableMapOf("link" to readableMapOf("display" to "automatic")),
        "expressCheckoutElement" to readableMapOf(
          "applePay" to readableMapOf("buttonType" to "checkout"),
          "googlePay" to readableMapOf(
            "display" to "never",
            "label" to "Total",
            "buttonType" to "checkout",
            "additionalEnabledNetworks" to readableArrayOf("INTERAC"),
          ),
          "link" to readableMapOf("display" to "never"),
          "appearance" to readableMapOf(
            "buttonTheme" to "dark",
            "buttonLayout" to readableMapOf("maxColumns" to 2, "maxRows" to 1),
            "borderRadius" to 12,
          ),
        ),
      ),
      context,
    ) {}.configuration.readField<ExpressCheckoutElement.Configuration>("expressCheckoutElementConfiguration")
    val googlePay = mapped.readField<ExpressGooglePay>("googlePayConfiguration")
    assertEquals(ExpressGooglePay.Display.Never, googlePay.readField("display"))
    assertEquals("Total", googlePay.readField<String>("label"))
    assertEquals(ExpressGooglePay.ButtonType.Checkout, googlePay.readField("buttonType"))
    assertEquals(listOf("INTERAC"), googlePay.readField("additionalEnabledNetworks"))
    assertEquals(ExpressLink.Display.Never, mapped.readField<ExpressLink>("linkConfiguration").readField("display"))
    val appearance = mapped.readField<ExpressAppearance>("appearance")
    assertEquals(ExpressAppearance.ButtonTheme.Dark, appearance.readField("buttonTheme"))
    assertEquals(12f, appearance.readField<Float>("cornerRadiusDp"))
    val layout = appearance.readField<ExpressAppearance.ButtonLayout>("buttonLayout")
    assertEquals(2, layout.readField<Int>("maxColumns"))
    assertEquals(1, layout.readField<Int>("maxRows"))
  }

  @Test
  @Config(qualifiers = "notnight")
  @OptIn(InternalComposeApi::class)
  fun `automatic Google Pay button contrasts with forced dark checkout on a light device`() {
    val express = CheckoutConfigurationMapper.map(
      readableMapOf(
        "clientSecret" to "cs_test_secret_123",
        "style" to "alwaysDark",
        "expressCheckoutElement" to readableMapOf(),
      ),
      context,
    ) {}.configuration.readField<ExpressCheckoutElement.Configuration>("expressCheckoutElementConfiguration")
    val theme = express.readField<ExpressAppearance>("appearance").readField<ExpressAppearance.ButtonTheme>("buttonTheme")
    // Run the SDK's own internal Google Pay theme resolver in the RN Compose host.
    val resolve = Class.forName("com.stripe.android.elements.ece.ExpressCheckoutElementContentKt")
      .declaredMethods.single { it.name == "toGooglePayButtonTheme" }.apply { isAccessible = true }
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    var actual: String? = null
    var control: String? = null
    val react = object : BridgeReactContext(activity.get().application) {
      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? = null
    }
    react.onHostResume(activity.get())
    val host = object : StripeAbstractComposeView(react) {
      @Composable
      override fun Content() {
        actual = (resolve.invoke(null, theme, currentComposer, 0) as Enum<*>).name
        control = (resolve.invoke(null, ExpressAppearance.ButtonTheme.Light, currentComposer, 0) as Enum<*>).name
      }
    }
    try {
      activity.get().setContentView(host)
      assertEquals("Light", control)
      assertEquals("Light", actual)
    } finally {
      host.handleOnDropViewInstance()
      react.onHostPause()
      react.onHostDestroy()
      react.destroy()
      activity.pause().stop().destroy()
    }
  }

  @Test
  fun `unconfigured express checkout remains disabled`() {
    val configuration = CheckoutConfigurationMapper.map(readableMapOf("clientSecret" to "cs_test_secret"), context) {}
    assertNull(configuration.configuration.readField<Any?>("expressCheckoutElementConfiguration"))
  }

  @Test
  fun `empty configuration preserves native wallet and appearance defaults`() {
    val mapped = ExpressCheckoutConfigurationMapper.map(readableMapOf())
    val defaults = ExpressCheckoutElement.Configuration()
    for (wallet in listOf("googlePayConfiguration", "linkConfiguration")) {
      assertEquals(
        defaults.readField<Any>(wallet).readField<Any>("display"),
        mapped.readField<Any>(wallet).readField<Any>("display"),
      )
    }
    val googlePay = mapped.readField<ExpressGooglePay>("googlePayConfiguration")
    assertNull(googlePay.readField<String?>("label"))
    assertEquals(ExpressGooglePay.ButtonType.Pay, googlePay.readField("buttonType"))
    assertEquals(emptyList<String>(), googlePay.readField("additionalEnabledNetworks"))
    val appearance = mapped.readField<ExpressAppearance>("appearance")
    val nativeAppearance = defaults.readField<ExpressAppearance>("appearance")
    assertEquals(nativeAppearance.readField<Float>("cornerRadiusDp"), appearance.readField<Float>("cornerRadiusDp"))
    assertEquals(nativeAppearance.readField<Any>("buttonTheme"), appearance.readField<Any>("buttonTheme"))
    val layout = appearance.readField<ExpressAppearance.ButtonLayout>("buttonLayout")
    assertNull(layout.readField<Int?>("maxRows"))
    assertNull(layout.readField<Int?>("maxColumns"))
  }

  @Test
  fun `maps Google Pay buy button`() = assertGooglePayButtonType("buy", ExpressGooglePay.ButtonType.Buy)

  @Test
  fun `maps Google Pay book button`() = assertGooglePayButtonType("book", ExpressGooglePay.ButtonType.Book)

  @Test
  fun `maps Google Pay checkout button`() = assertGooglePayButtonType("checkout", ExpressGooglePay.ButtonType.Checkout)

  @Test
  fun `maps Google Pay donate button`() = assertGooglePayButtonType("donate", ExpressGooglePay.ButtonType.Donate)

  @Test
  fun `maps Google Pay order button`() = assertGooglePayButtonType("order", ExpressGooglePay.ButtonType.Order)

  @Test
  fun `maps Google Pay subscribe button`() =
    assertGooglePayButtonType("subscribe", ExpressGooglePay.ButtonType.Subscribe)

  @Test
  fun `maps Google Pay plain button`() = assertGooglePayButtonType("plain", ExpressGooglePay.ButtonType.Plain)

  @Test
  fun `maps Google Pay pay button`() = assertGooglePayButtonType("pay", ExpressGooglePay.ButtonType.Pay)

  @Test
  fun `maps automatic Google Pay display`() = assertGooglePayDisplay("automatic", ExpressGooglePay.Display.Automatic)

  @Test
  fun `maps never Google Pay display`() = assertGooglePayDisplay("never", ExpressGooglePay.Display.Never)

  @Test
  fun `maps automatic Link display`() = assertLinkDisplay("automatic", ExpressLink.Display.Automatic)

  @Test
  fun `maps never Link display`() = assertLinkDisplay("never", ExpressLink.Display.Never)

  @Test
  fun `rejects native enum names instead of wire button types`() =
    assertUnsupportedValue("googlePay", "buttonType", "Checkout")

  @Test
  fun `rejects unsupported Google Pay display`() = assertUnsupportedValue("googlePay", "display", "invalid")

  @Test
  fun `rejects unsupported Link display`() = assertUnsupportedValue("link", "display", "invalid")

  @Test
  fun `maps automatic button theme`() = assertButtonTheme("automatic", ExpressAppearance.ButtonTheme.Automatic)

  @Test
  fun `maps light button theme`() = assertButtonTheme("light", ExpressAppearance.ButtonTheme.Light)

  @Test
  fun `maps dark button theme`() = assertButtonTheme("dark", ExpressAppearance.ButtonTheme.Dark)

  @Test
  fun `rejects unsupported button theme`() = assertUnsupportedValue("appearance", "buttonTheme", "invalid")

  @Test
  fun `accepts zero border radius`() {
    val appearance = mapAppearance(readableMapOf("borderRadius" to 0))
    assertEquals(0f, appearance.readField<Float>("cornerRadiusDp"))
  }

  @Test
  fun `rejects negative border radius`() = assertInvalidBorderRadius(-1.0)

  @Test
  fun `rejects negative border radius that underflows native float`() = assertInvalidBorderRadius(-Double.MIN_VALUE)

  @Test
  fun `rejects NaN border radius`() = assertInvalidBorderRadius(Double.NaN)

  @Test
  fun `rejects infinite border radius`() = assertInvalidBorderRadius(Double.POSITIVE_INFINITY)

  @Test
  fun `rejects border radius that overflows native float`() = assertInvalidBorderRadius(Double.MAX_VALUE)

  @Test
  fun `preserves unspecified dimensions and accepts layout boundaries`() {
    for (key in listOf("maxRows", "maxColumns")) {
      for (value in listOf(null, 1, 10)) {
        val layout = mapAppearance(readableMapOf("buttonLayout" to readableMapOf(key to value)))
          .readField<ExpressAppearance.ButtonLayout>("buttonLayout")
        assertEquals(value, layout.readField<Int?>(key))
        assertNull(layout.readField<Int?>(if (key == "maxRows") "maxColumns" else "maxRows"))
      }
    }
  }

  @Test
  fun `native layout setters reject out of bounds dimensions`() {
    for (key in listOf("maxRows", "maxColumns")) {
      for (value in listOf(-1, 0, 11)) {
        val error = assertThrows(IllegalArgumentException::class.java) {
          mapAppearance(readableMapOf("buttonLayout" to readableMapOf(key to value)))
        }
        assertEquals("$key must be between 1 and 10 or null.", error.message)
      }
    }
  }

  private fun assertGooglePayButtonType(value: String, expected: ExpressGooglePay.ButtonType) {
    val configuration = ExpressCheckoutConfigurationMapper.map(
      readableMapOf("googlePay" to readableMapOf("buttonType" to value)),
    )
    assertEquals(expected, configuration.readField<ExpressGooglePay>("googlePayConfiguration").readField("buttonType"))
  }

  private fun assertGooglePayDisplay(value: String, expected: ExpressGooglePay.Display) {
    val configuration = ExpressCheckoutConfigurationMapper.map(
      readableMapOf("googlePay" to readableMapOf("display" to value)),
    )
    assertEquals(expected, configuration.readField<ExpressGooglePay>("googlePayConfiguration").readField("display"))
  }

  private fun assertLinkDisplay(value: String, expected: ExpressLink.Display) {
    val configuration = ExpressCheckoutConfigurationMapper.map(
      readableMapOf("link" to readableMapOf("display" to value)),
    )
    assertEquals(expected, configuration.readField<ExpressLink>("linkConfiguration").readField("display"))
  }

  private fun assertUnsupportedValue(configuration: String, field: String, value: String) {
    val error = assertThrows(IllegalArgumentException::class.java) {
      ExpressCheckoutConfigurationMapper.map(readableMapOf(configuration to readableMapOf(field to value)))
    }
    assertEquals(
      "Unsupported Checkout configuration value `$value` for `expressCheckoutElement.$configuration.$field`.",
      error.message,
    )
  }

  private fun assertButtonTheme(value: String, expected: ExpressAppearance.ButtonTheme) {
    val appearance = mapAppearance(readableMapOf("buttonTheme" to value))
    assertEquals(expected, appearance.readField("buttonTheme"))
  }

  private fun assertInvalidBorderRadius(value: Double) {
    val error = assertThrows(IllegalArgumentException::class.java) {
      mapAppearance(readableMapOf("borderRadius" to value))
    }
    assertEquals(
      "expressCheckoutElement.appearance.borderRadius must be finite and greater than or equal to 0.",
      error.message,
    )
  }

  private fun mapAppearance(params: ReadableMap): ExpressAppearance =
    ExpressCheckoutConfigurationMapper.map(readableMapOf("appearance" to params)).readField("appearance")

  @Suppress("UNCHECKED_CAST")
  private inline fun <reified T> Any.readField(name: String): T =
    javaClass.getDeclaredField(name).let { field ->
      field.isAccessible = true
      field.get(this) as T
    }
}
