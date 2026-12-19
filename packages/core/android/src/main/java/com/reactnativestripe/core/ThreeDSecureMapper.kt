package com.reactnativestripe.core

import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.stripe.android.PaymentAuthConfig

private fun ReadableMap?.getIntOrNull(key: String): Int? =
  if (this?.hasKey(key) == true && this.getType(key) == ReadableType.Number) {
    this.getInt(key)
  } else {
    null
  }

fun mapToUICustomization(params: ReadableMap): PaymentAuthConfig.Stripe3ds2UiCustomization {
  val labelCustomization = params.getMap("label")
  val navigationBarCustomization = params.getMap("navigationBar")
  val textBoxCustomization = params.getMap("textField")
  val submitButtonCustomization = params.getMap("submitButton")
  val cancelButtonCustomization = params.getMap("cancelButton")
  val nextButtonCustomization = params.getMap("nextButton")
  val continueButtonCustomization = params.getMap("continueButton")
  val resendButtonCustomization = params.getMap("resendButton")

  val labelCustomizationBuilder = PaymentAuthConfig.Stripe3ds2LabelCustomization.Builder()
  val toolbarCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ToolbarCustomization.Builder()
  val textBoxCustomizationBuilder = PaymentAuthConfig.Stripe3ds2TextBoxCustomization.Builder()

  val submitButtonCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ButtonCustomization.Builder()
  val cancelButtonCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ButtonCustomization.Builder()
  val nextButtonCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ButtonCustomization.Builder()
  val continueButtonCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ButtonCustomization.Builder()
  val resendButtonCustomizationBuilder = PaymentAuthConfig.Stripe3ds2ButtonCustomization.Builder()

  labelCustomization?.getString("headingTextColor")?.let {
    labelCustomizationBuilder.setHeadingTextColor(it)
  }
  labelCustomization?.getString("textColor")?.let {
    labelCustomizationBuilder.setTextColor(it)
  }
  labelCustomization.getIntOrNull("headingFontSize")?.let {
    labelCustomizationBuilder.setHeadingTextFontSize(it)
  }
  labelCustomization.getIntOrNull("textFontSize")?.let {
    labelCustomizationBuilder.setTextFontSize(it)
  }

  navigationBarCustomization?.getString("headerText")?.let {
    toolbarCustomizationBuilder.setHeaderText(it)
  }
  navigationBarCustomization?.getString("buttonText")?.let {
    toolbarCustomizationBuilder.setButtonText(it)
  }
  navigationBarCustomization?.getString("textColor")?.let {
    toolbarCustomizationBuilder.setTextColor(it)
  }
  navigationBarCustomization?.getString("statusBarColor")?.let {
    toolbarCustomizationBuilder.setStatusBarColor(it)
  }
  navigationBarCustomization?.getString("backgroundColor")?.let {
    toolbarCustomizationBuilder.setBackgroundColor(it)
  }
  navigationBarCustomization.getIntOrNull("textFontSize")?.let {
    toolbarCustomizationBuilder.setTextFontSize(it)
  }

  textBoxCustomization?.getString("borderColor")?.let {
    textBoxCustomizationBuilder.setBorderColor(it)
  }
  textBoxCustomization?.getString("textColor")?.let {
    textBoxCustomizationBuilder.setTextColor(it)
  }
  textBoxCustomization.getIntOrNull("borderWidth")?.let {
    textBoxCustomizationBuilder.setBorderWidth(it)
  }
  textBoxCustomization.getIntOrNull("borderRadius")?.let {
    textBoxCustomizationBuilder.setCornerRadius(it)
  }
  textBoxCustomization.getIntOrNull("textFontSize")?.let {
    textBoxCustomizationBuilder.setTextFontSize(it)
  }

  submitButtonCustomization?.getString("backgroundColor")?.let {
    submitButtonCustomizationBuilder.setBackgroundColor(it)
  }
  submitButtonCustomization.getIntOrNull("borderRadius")?.let {
    submitButtonCustomizationBuilder.setCornerRadius(it)
  }
  submitButtonCustomization?.getString("textColor")?.let {
    submitButtonCustomizationBuilder.setTextColor(it)
  }
  submitButtonCustomization.getIntOrNull("textFontSize")?.let {
    submitButtonCustomizationBuilder.setTextFontSize(it)
  }

  cancelButtonCustomization?.getString("backgroundColor")?.let {
    cancelButtonCustomizationBuilder.setBackgroundColor(it)
  }
  cancelButtonCustomization.getIntOrNull("borderRadius")?.let {
    cancelButtonCustomizationBuilder.setCornerRadius(it)
  }
  cancelButtonCustomization?.getString("textColor")?.let {
    cancelButtonCustomizationBuilder.setTextColor(it)
  }
  cancelButtonCustomization.getIntOrNull("textFontSize")?.let {
    cancelButtonCustomizationBuilder.setTextFontSize(it)
  }

  continueButtonCustomization?.getString("backgroundColor")?.let {
    continueButtonCustomizationBuilder.setBackgroundColor(it)
  }
  continueButtonCustomization.getIntOrNull("borderRadius")?.let {
    continueButtonCustomizationBuilder.setCornerRadius(it)
  }
  continueButtonCustomization?.getString("textColor")?.let {
    continueButtonCustomizationBuilder.setTextColor(it)
  }
  continueButtonCustomization.getIntOrNull("textFontSize")?.let {
    continueButtonCustomizationBuilder.setTextFontSize(it)
  }

  nextButtonCustomization?.getString("backgroundColor")?.let {
    nextButtonCustomizationBuilder.setBackgroundColor(it)
  }
  nextButtonCustomization.getIntOrNull("borderRadius")?.let {
    nextButtonCustomizationBuilder.setCornerRadius(it)
  }
  nextButtonCustomization?.getString("textColor")?.let {
    nextButtonCustomizationBuilder.setTextColor(it)
  }
  nextButtonCustomization.getIntOrNull("textFontSize")?.let {
    nextButtonCustomizationBuilder.setTextFontSize(it)
  }

  resendButtonCustomization?.getString("backgroundColor")?.let {
    resendButtonCustomizationBuilder.setBackgroundColor(it)
  }
  resendButtonCustomization.getIntOrNull("borderRadius")?.let {
    resendButtonCustomizationBuilder.setCornerRadius(it)
  }
  resendButtonCustomization?.getString("textColor")?.let {
    resendButtonCustomizationBuilder.setTextColor(it)
  }
  resendButtonCustomization.getIntOrNull("textFontSize")?.let {
    resendButtonCustomizationBuilder.setTextFontSize(it)
  }

  val uiCustomization =
    PaymentAuthConfig.Stripe3ds2UiCustomization
      .Builder()
      .setLabelCustomization(labelCustomizationBuilder.build())
      .setToolbarCustomization(toolbarCustomizationBuilder.build())
      .setTextBoxCustomization(textBoxCustomizationBuilder.build())
      .setButtonCustomization(
        submitButtonCustomizationBuilder.build(),
        PaymentAuthConfig.Stripe3ds2UiCustomization.ButtonType.SUBMIT,
      ).setButtonCustomization(
        continueButtonCustomizationBuilder.build(),
        PaymentAuthConfig.Stripe3ds2UiCustomization.ButtonType.CONTINUE,
      ).setButtonCustomization(
        nextButtonCustomizationBuilder.build(),
        PaymentAuthConfig.Stripe3ds2UiCustomization.ButtonType.SELECT,
      ).setButtonCustomization(
        cancelButtonCustomizationBuilder.build(),
        PaymentAuthConfig.Stripe3ds2UiCustomization.ButtonType.CANCEL,
      ).setButtonCustomization(
        resendButtonCustomizationBuilder.build(),
        PaymentAuthConfig.Stripe3ds2UiCustomization.ButtonType.RESEND,
      )

  params.getString("accentColor")?.let { uiCustomization.setAccentColor(it) }

  return uiCustomization.build()
}
