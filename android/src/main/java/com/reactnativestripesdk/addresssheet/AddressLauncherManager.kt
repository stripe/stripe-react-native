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
  /** The call's publishable key, read when the sheet opens. Falls back to [StripeClientHolder.publishableKey]. */
  private val callPublishableKey: String? = null,
  private var callback: ((error: WritableMap?, address: AddressDetails?) -> Unit),
) : StripeUIManager(context) {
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
    val publishableKey = callPublishableKey ?: StripeClientHolder.publishableKey
    publishableKey?.let { key ->
      @SuppressLint("RestrictedApi")
      addressLauncher =
        AddressLauncher(activity, signal, ::onAddressLauncherResult).also {
          it.present(publishableKey = key, configuration = configuration)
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
