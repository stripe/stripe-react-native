package com.reactnativestripe.core

import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.AppInfo
import com.stripe.android.core.exception.APIException
import com.stripe.android.core.exception.AuthenticationException
import com.stripe.android.core.exception.InvalidRequestException
import com.stripe.android.core.exception.StripeException
import com.stripe.android.core.reactnative.ReactNativeAnalytics
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.exception.CardException
import com.stripe.android.model.RadarSession

@ReactModule(name = StripeSdkModule.NAME)
@OptIn(ReactNativeSdkInternal::class)
class StripeSdkModule(
  reactContext: ReactApplicationContext,
) : NativeStripeCoreSdkModuleSpec(reactContext) {
  override fun initialise(
    params: ReadableMap,
    promise: Promise,
  ) {
    val publishableKey = stringOrNull(params, "publishableKey") as String
    val appInfo = params.getMap("appInfo") as ReadableMap
    val stripeAccountId = stringOrNull(params, "stripeAccountId")
    val urlScheme = stringOrNull(params, "urlScheme")
    val setReturnUrlSchemeOnAndroid = booleanOr(params, "setReturnUrlSchemeOnAndroid", false)

    if (params.hasKey("advancedFraudSignalsEnabled")) {
      Stripe.advancedFraudSignalsEnabled = params.getBoolean("advancedFraudSignalsEnabled")
    }

    params.getMap("threeDSecureParams")?.let { configure3dSecure(it) }

    val name = stringOrNull(appInfo, "name") ?: ""
    val partnerId = stringOrNull(appInfo, "partnerId") ?: ""
    val version = stringOrNull(appInfo, "version") ?: ""
    val url = stringOrNull(appInfo, "url") ?: ""
    Stripe.appInfo = AppInfo.create(name, version, url, partnerId)

    StripeClientHolder.publishableKey = publishableKey
    StripeClientHolder.stripeAccountId = stripeAccountId
    StripeClientHolder.urlScheme = if (setReturnUrlSchemeOnAndroid) urlScheme else null
    StripeClientHolder.stripe =
      Stripe(reactApplicationContext, publishableKey, stripeAccountId)

    PaymentConfiguration.init(reactApplicationContext, publishableKey, stripeAccountId)

    ReactNativeAnalytics.isNewArchitecture = true
    ReactNativeAnalytics.reactNativeVersion =
      with(ReactNativeVersion.VERSION) {
        "${get("major")}.${get("minor")}.${get("patch")}"
      }
    StripeClientHolder.markInstalled()
    promise.resolve(null)
  }

  override fun createRadarSession(promise: Promise) {
    val stripe = StripeClientHolder.stripe
    if (stripe == null) {
      promise.resolve(missingInitError())
      return
    }

    val activity = currentActivity(promise) ?: return
    stripe.createRadarSession(
      stripeAccountId = StripeClientHolder.stripeAccountId,
      callback =
        object : com.stripe.android.ApiResultCallback<RadarSession> {
          override fun onSuccess(result: RadarSession) {
            val response = Arguments.createMap()
            response.putString("id", result.id)
            promise.resolve(response)
          }

          override fun onError(e: Exception) {
            promise.resolve(failed(e))
          }
        },
      activity = activity as? AppCompatActivity,
    )
  }

  private fun configure3dSecure(params: ReadableMap) {
    val stripe3dsConfigBuilder = PaymentAuthConfig.Stripe3ds2Config.Builder()
    intOrNull(params, "timeout")?.let { stripe3dsConfigBuilder.setTimeout(it) }
    val uiCustomization = mapToUICustomization(params)
    PaymentAuthConfig.init(
      PaymentAuthConfig
        .Builder()
        .set3ds2Config(stripe3dsConfigBuilder.setUiCustomization(uiCustomization).build())
        .build(),
    )
  }

  private fun currentActivity(promise: Promise): FragmentActivity? {
    (reactApplicationContext.currentActivity as? FragmentActivity)?.let { return it }
    promise.resolve(
      errorMap(
        "Failed",
        "Activity doesn't exist yet. You can safely retry this method.",
        null,
        null,
        null,
        null,
      ),
    )
    return null
  }

  companion object {
    const val NAME = NativeStripeCoreSdkModuleSpec.NAME
  }
}

private fun stringOrNull(
  map: ReadableMap?,
  key: String,
): String? =
  if (map?.hasKey(key) == true && map.getType(key) == ReadableType.String) {
    map.getString(key)
  } else {
    null
  }

private fun booleanOr(
  map: ReadableMap,
  key: String,
  default: Boolean,
): Boolean =
  if (map.hasKey(key) && map.getType(key) == ReadableType.Boolean) {
    map.getBoolean(key)
  } else {
    default
  }

private fun intOrNull(
  map: ReadableMap?,
  key: String,
): Int? =
  if (map?.hasKey(key) == true && map.getType(key) == ReadableType.Number) {
    map.getInt(key)
  } else {
    null
  }

private fun missingInitError(): WritableMap =
  errorMap(
    "Failed",
    "Stripe has not been initialized. Initialize Stripe in your app with the StripeProvider component or the initStripe method.",
    "Stripe has not been initialized. Initialize Stripe in your app with the StripeProvider component or the initStripe method.",
    null,
    null,
    null,
  )

private fun failed(error: Exception): WritableMap =
  when (error) {
    is CardException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is InvalidRequestException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is AuthenticationException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is APIException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is StripeException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    else ->
      errorMap("Failed", error.message, error.localizedMessage, null, null, null)
  }

private fun errorMap(
  code: String,
  message: String?,
  localizedMessage: String?,
  declineCode: String?,
  type: String?,
  stripeErrorCode: String?,
): WritableMap {
  val map = Arguments.createMap()
  val details = Arguments.createMap()
  details.putString("code", code)
  details.putString("message", message)
  details.putString("localizedMessage", localizedMessage)
  details.putString("declineCode", declineCode)
  details.putString("type", type)
  details.putString("stripeErrorCode", stripeErrorCode)
  map.putMap("error", details)
  return map
}
