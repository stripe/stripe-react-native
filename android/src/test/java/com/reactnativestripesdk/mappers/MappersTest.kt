package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import com.reactnativestripe.core.mapToUICustomization
import com.reactnativestripesdk.utils.readableMapOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@SuppressLint("RestrictedApi")
@RunWith(RobolectricTestRunner::class)
class MappersTest {
  @Test
  fun mapToUICustomization_appliesTextBoxCustomization() {
    val result =
      mapToUICustomization(
        readableMapOf(
          "textField" to
            readableMapOf(
              "borderColor" to "#FF0000",
              "textColor" to "#00FF00",
              "borderWidth" to 2,
              "borderRadius" to 4,
              "textFontSize" to 16,
            ),
        ),
      )

    // StripeUiCustomization lives in stripe-3ds2-android and is not on the unit-test
    // compile classpath, so assert through reflection without naming that type.
    val stripeUi = result.javaClass.getMethod("getUiCustomization").invoke(result)
    assertNotNull(stripeUi)
    val textBox =
      stripeUi!!.javaClass.getMethod("getTextBoxCustomization").invoke(stripeUi)
    assertNotNull(textBox)
    assertEquals("#FF0000", textBox!!.javaClass.getMethod("getBorderColor").invoke(textBox))
    assertEquals("#00FF00", textBox.javaClass.getMethod("getTextColor").invoke(textBox))
    assertEquals(2, textBox.javaClass.getMethod("getBorderWidth").invoke(textBox))
    assertEquals(4, textBox.javaClass.getMethod("getCornerRadius").invoke(textBox))
    assertEquals(16, textBox.javaClass.getMethod("getTextFontSize").invoke(textBox))
  }
}
