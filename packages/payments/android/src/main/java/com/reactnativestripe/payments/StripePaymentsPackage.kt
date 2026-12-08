package com.reactnativestripe.payments

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.reactnativestripesdk.AuBECSDebitFormViewManager
import com.reactnativestripesdk.CardFieldViewManager
import com.reactnativestripesdk.CardFormViewManager
import com.reactnativestripesdk.EmbeddedPaymentElementViewManager
import com.reactnativestripesdk.GooglePayButtonManager
import com.reactnativestripesdk.PaymentMethodMessagingElementViewManager
import com.reactnativestripesdk.StripeContainerManager
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.addresssheet.AddressSheetViewManager
import com.reactnativestripesdk.checkout.CheckoutCurrencySelectorElementViewManager
import com.reactnativestripesdk.checkout.CheckoutExpressCheckoutElementViewManager
import com.reactnativestripesdk.checkout.CheckoutPaymentElementViewManager

fun paymentsModule(
  name: String,
  reactContext: ReactApplicationContext,
): NativeModule? =
  if (name == StripePaymentsModule.NAME) {
    StripePaymentsModule(reactContext)
  } else {
    null
  }

fun paymentsModuleInfos(): Map<String, ReactModuleInfo> {
  val reactModule = StripePaymentsModule::class.java.getAnnotation(ReactModule::class.java)
  val info =
    ReactModuleInfo(
      reactModule?.name ?: StripePaymentsModule.NAME,
      StripePaymentsModule::class.java.name,
      false,
      reactModule?.needsEagerInit ?: false,
      reactModule?.isCxxModule ?: false,
      true,
    )
  return mapOf(info.name to info)
}

class StripePaymentsPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? = paymentsModule(name, reactContext)

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(
      CardFieldViewManager(),
      AuBECSDebitFormViewManager(),
      StripeContainerManager(),
      CardFormViewManager(),
      GooglePayButtonManager(),
      AddressSheetViewManager(),
      EmbeddedPaymentElementViewManager(),
      CheckoutPaymentElementViewManager(),
      CheckoutCurrencySelectorElementViewManager(),
      CheckoutExpressCheckoutElementViewManager(),
      PaymentMethodMessagingElementViewManager(),
    )

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val infos = paymentsModuleInfos()
    return ReactModuleInfoProvider { infos }
  }
}
