package com.reactnativestripesdk.addresssheet

import android.annotation.SuppressLint
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingActivityError
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.addresselement.AddressDetails
import com.stripe.android.paymentsheet.addresselement.AddressLauncher
import com.stripe.android.paymentsheet.addresselement.AddressLauncherResult

@OptIn(ReactNativeSdkInternal::class)
class AddressLauncherManager(
  context: ReactApplicationContext,
  appearance: PaymentSheet.Appearance,
  defaultAddress: AddressDetails?,
  allowedCountries: Set<String>,
  buttonTitle: String?,
  title: String?,
  autocompleteCountries: Set<String>,
  additionalFields: AddressLauncher.AdditionalFieldsConfiguration?,
  private val callPublishableKey: String?,
  private var callback: ((error: WritableMap?, address: AddressDetails?) -> Unit),
) : StripeUIManager(context) {
  companion object {
    var publishableKey: String? = null
  }

  private lateinit var addressLauncher: AddressLauncher
  private var configuration =
    AddressLauncher.Configuration(
      appearance = appearance,
      address = defaultAddress,
      allowedCountries = allowedCountries,
      buttonTitle = buttonTitle,
      additionalFields = additionalFields,
      title = title,
      autocompleteCountries = autocompleteCountries,
    )

  override fun onPresent() {
    val activity = getCurrentActivityOrResolveWithError(promise)
    if (activity == null) {
      // The promise is null for AddressSheetView. Without this callback, presented stays true
      // and a later visible toggle never launches.
      callback.invoke(createMissingActivityError(), null)
      return
    }
    val key = callPublishableKey ?: StripeClientHolder.installed().publishableKey ?: publishableKey
    key?.let { publishableKey ->
      @SuppressLint("RestrictedApi")
      addressLauncher =
        AddressLauncher(activity, signal, ::onAddressLauncherResult).also {
          it.present(publishableKey = publishableKey, configuration = configuration)
        }
    }
      ?: run {
        callback.invoke(
          createError(
            ErrorType.Failed.toString(),
            "No publishable key set. Stripe has not been initialized. " +
              "Mount a StripeClientProvider or call installStripeClient before this call.",
          ),
          null,
        )
      }
  }

  private fun onAddressLauncherResult(result: AddressLauncherResult) {
    when (result) {
      is AddressLauncherResult.Canceled -> {
        callback.invoke(
          createError(ErrorType.Canceled.toString(), "The flow has been canceled."),
          null,
        )
      }
      is AddressLauncherResult.Succeeded -> {
        callback.invoke(null, result.address)
      }
    }
  }
}
