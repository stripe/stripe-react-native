package com.reactnativestripesdk

import android.os.Looper
import android.view.ContextThemeWrapper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.modules.i18nmanager.I18nUtil
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.stripe.android.core.model.CountryCode
import com.stripe.android.databinding.StripeCardFormViewBinding
import com.stripe.android.databinding.StripeCardMultilineWidgetBinding
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows

@RunWith(RobolectricTestRunner::class)
class CardFormViewTest {
  @Before
  fun setUp() {
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(RuntimeEnvironment.getApplication())
    I18nUtil.instance.allowRTL(RuntimeEnvironment.getApplication(), false)
  }

  @Test
  fun requestBlurFromJS_clearsTheFocusedField() {
    val (view, bridgeContext) = cardFormView()
    try {
      val binding = formBinding(view)
      val fields = StripeCardMultilineWidgetBinding.bind(binding.cardMultilineWidget)
      fields.etCvc.requestFocus()
      Shadows.shadowOf(Looper.getMainLooper()).idle()

      view.requestBlurFromJS()
      Shadows.shadowOf(Looper.getMainLooper()).idle()

      assertFalse(fields.etCvc.hasFocus())
      assertFalse(fields.etCardNumber.hasFocus())
      assertFalse(fields.etExpiry.hasFocus())
      assertFalse(binding.postalCode.hasFocus())
    } finally {
      bridgeContext.destroy()
    }
  }

  @Test
  fun requestClearFromJS_emptiesCardFieldsAndRestoresDefaultCountry() {
    val (view, bridgeContext) = cardFormView()
    try {
      fillCardAndSelectCanada(view)
      view.requestClearFromJS()
      Shadows.shadowOf(Looper.getMainLooper()).idle()
      assertCardFieldsEmptyAndCountryRestored(view, "US")
    } finally {
      bridgeContext.destroy()
    }
  }

  @Test
  fun clear_emptiesCardFieldsAndRestoresDefaultCountry() {
    val (view, bridgeContext) = cardFormView()
    try {
      fillCardAndSelectCanada(view)
      CardFormViewManager().clear(view)
      Shadows.shadowOf(Looper.getMainLooper()).idle()
      assertCardFieldsEmptyAndCountryRestored(view, "US")
    } finally {
      bridgeContext.destroy()
    }
  }

  @Test
  fun requestClearFromJS_leavesCountryWhenNoDefaultIsSet() {
    val (view, bridgeContext) = cardFormView()
    try {
      view.setDefaultValues(JavaOnlyMap())
      val binding = formBinding(view)
      binding.countryLayout.setSelectedCountryCode(CountryCode("CA"))

      view.requestClearFromJS()
      Shadows.shadowOf(Looper.getMainLooper()).idle()

      assertEquals("CA", binding.countryLayout.getSelectedCountryCode()?.value)
    } finally {
      bridgeContext.destroy()
    }
  }

  private fun fillCardAndSelectCanada(view: CardFormView) {
    view.setDefaultValues(JavaOnlyMap.of("countryCode", "US"))
    val binding = formBinding(view)
    val fields = StripeCardMultilineWidgetBinding.bind(binding.cardMultilineWidget)
    fields.etCardNumber.setText("4242424242424242")
    fields.etExpiry.setText("12/34")
    fields.etCvc.setText("123")
    binding.postalCode.setText("94107")
    binding.countryLayout.setSelectedCountryCode(CountryCode("CA"))
  }

  private fun assertCardFieldsEmptyAndCountryRestored(
    view: CardFormView,
    country: String,
  ) {
    val binding = formBinding(view)
    val fields = StripeCardMultilineWidgetBinding.bind(binding.cardMultilineWidget)
    assertEquals("", fields.etCardNumber.text.toString())
    assertEquals("", fields.etExpiry.text.toString())
    assertEquals("", fields.etCvc.text.toString())
    assertEquals("", binding.postalCode.text.toString())
    assertEquals(country, binding.countryLayout.getSelectedCountryCode()?.value)
  }

  private fun formBinding(view: CardFormView): StripeCardFormViewBinding =
    StripeCardFormViewBinding.bind(view.getChildAt(0))

  private fun cardFormView(): Pair<CardFormView, BridgeReactContext> {
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = EventDispatcherBridgeReactContext(app)
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val themedContext = ThemedReactContext(bridgeContext, themed, null, -1)
    return CardFormView(themedContext) to bridgeContext
  }
}
