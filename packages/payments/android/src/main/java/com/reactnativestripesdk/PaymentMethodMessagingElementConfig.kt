@file:OptIn(PaymentMethodMessagingElementPreview::class)

package com.reactnativestripesdk

import com.reactnativestripe.payments.BuildConfig
import android.content.Context
import android.content.res.Configuration
import android.util.Log
import androidx.core.graphics.toColorInt
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.reactnativestripesdk.utils.PaymentMethodMessagingElementAppearanceException
import com.reactnativestripesdk.utils.PaymentMethodMessagingElementConfigurationException
import com.reactnativestripesdk.utils.getDoubleOrNull
import com.reactnativestripesdk.utils.getStringList
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentmethodmessaging.element.PaymentMethodMessagingElement
import com.stripe.android.paymentmethodmessaging.element.PaymentMethodMessagingElementPreview

@Throws(PaymentMethodMessagingElementConfigurationException::class)
fun parseElementConfiguration(map: ReadableMap): PaymentMethodMessagingElement.Configuration {
  val rawAmount =
    map.getDoubleOrNull("amount")
      ?: configurationError("`amount` is required")
  if (rawAmount.isNaN() || rawAmount.isInfinite() || rawAmount % 1.0 != 0.0) {
    configurationError("amount must be an integer")
  }
  val amount = rawAmount.toLong()
  val currency =
    map.getString("currency") ?: configurationError("`currency` is required")

  val locale = map.getString("locale")
  val countryCode = map.getString("country")
  val stringPaymentMethodTypes = map.getStringList("paymentMethodTypes")
  val paymentMethodTypes =
    stringPaymentMethodTypes?.mapNotNull { code ->
      val type = PaymentMethod.Type.fromCode(code)
      if (type == null && BuildConfig.DEBUG) {
        Log.w(TAG, "Dropping unknown paymentMethodTypes entry \"$code\".")
      }
      type
    }

  val config = PaymentMethodMessagingElement.Configuration()
  config.amount(amount)
  config.currency(currency)
  locale?.let { config.locale(it) }
  countryCode?.let { config.countryCode(it) }
  paymentMethodTypes?.let { config.paymentMethodTypes(it) }

  return config
}

fun parseAppearance(
  map: ReadableMap,
  context: Context,
): PaymentMethodMessagingElement.Appearance {
  val font =
    map.getMap("font")?.let {
      parseFont(
        it,
        context,
      )
    }

  val theme = getTheme(map, context)
  val textColor = dynamicColorFromParams(map, "textColor", theme)
  val linkTextColor = dynamicColorFromParams(map, "linkTextColor", theme)
  val appearance = PaymentMethodMessagingElement.Appearance()
  appearance.theme(theme)
  font?.let { appearance.font(font) }
  val colors = PaymentMethodMessagingElement.Appearance.Colors()
  textColor?.let { colors.textColor(it) }
  linkTextColor?.let { colors.linkTextColor(linkTextColor) }
  appearance.colors(colors)

  return appearance
}

private fun configurationError(message: String): Nothing =
  throw PaymentMethodMessagingElementConfigurationException(message)

private fun parseFont(
  map: ReadableMap,
  context: Context,
): PaymentMethodMessagingElement.Appearance.Font {
  val fontFamily =
    getFontResId(
      map,
      "family",
      context,
    )
  val size = map.getDoubleOrNull("size") ?: DEFAULT_FONT_SIZE

  val font =
    PaymentMethodMessagingElement.Appearance
      .Font()
      .fontFamily(fontFamily)
      .fontSizeSp(size.toFloat())

  return font
}

private fun automaticTheme(
  context: Context,
): PaymentMethodMessagingElement.Appearance.Theme {
  val nightMode =
    context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
  return if (nightMode == Configuration.UI_MODE_NIGHT_YES) {
    PaymentMethodMessagingElement.Appearance.Theme.DARK
  } else {
    PaymentMethodMessagingElement.Appearance.Theme.LIGHT
  }
}

private fun getTheme(
  map: ReadableMap,
  context: Context,
): PaymentMethodMessagingElement.Appearance.Theme {
  return when (map.getString("style")) {
    "dark" -> PaymentMethodMessagingElement.Appearance.Theme.DARK
    "flat" -> PaymentMethodMessagingElement.Appearance.Theme.FLAT
    "light" -> PaymentMethodMessagingElement.Appearance.Theme.LIGHT
    else -> automaticTheme(context)
  }
}

/**
 * Parses a ThemedColor from [params] at [key]. Supports both:
 * - Single hex string: "#RRGGBB"
 * - Light/dark object: { "light": "#RRGGBB", "dark": "#RRGGBB" }
 * For light/dark objects, chooses the appropriate color based on current UI mode.
 * Returns null if no color is provided.
 */
private fun dynamicColorFromParams(
  params: ReadableMap?,
  key: String,
  theme: PaymentMethodMessagingElement.Appearance.Theme,
): Int? {
  if (params == null) {
    return null
  }

  // First check if it's a nested map { "light": "#RRGGBB", "dark": "#RRGGBB" }
  if (params.hasKey(key) && params.getType(key) == ReadableType.Map) {
    val colorMap = params.getMap(key)
    val isDark = theme == PaymentMethodMessagingElement.Appearance.Theme.DARK

    // Pick the hex for current mode, or null
    val hex =
      if (isDark) {
        colorMap?.getString("dark")
      } else {
        colorMap?.getString("light")
      }

    return colorFromHex(hex)
  }

  // Check if it's a single color string
  return colorFromHex(params.getString(key))
}

@Throws(PaymentMethodMessagingElementAppearanceException::class)
private fun colorFromHex(hexString: String?): Int? =
  hexString?.trim()?.replace("#", "")?.let {
    val normalized =
      when (it.length) {
        HEX_COLOR_LENGTH_RGB_SHORT ->
          it.map { char -> "$char$char" }.joinToString(separator = "")
        HEX_COLOR_LENGTH_RGB, HEX_COLOR_LENGTH_ARGB -> it
        else -> null
      }
    if (normalized != null) {
      "#$normalized".toColorInt()
    } else {
      throw PaymentMethodMessagingElementAppearanceException(
        "Failed to set appearance. Expected hex string of length 3, 6, or 8, but received: $it",
      )
    }
  }

private const val TAG = "PaymentMethodMessagingElement"
private const val DEFAULT_FONT_SIZE = 16.0
private const val HEX_COLOR_LENGTH_RGB_SHORT = 3
private const val HEX_COLOR_LENGTH_RGB = 6
private const val HEX_COLOR_LENGTH_ARGB = 8
