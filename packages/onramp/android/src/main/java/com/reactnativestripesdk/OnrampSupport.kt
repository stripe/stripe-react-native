package com.reactnativestripesdk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.WritableNativeMap
import com.reactnativestripe.core.ProcessClientGuard
import com.stripe.android.model.CardBrand
import com.stripe.android.paymentsheet.PaymentSheet

enum class ErrorType {
  Failed,
  Canceled,
  Unknown,
}

fun createError(
  code: String,
  message: String?,
): WritableMap {
  val map = Arguments.createMap()
  val details = Arguments.createMap()
  details.putString("code", code)
  putNullable(details, "message", message)
  putNullable(details, "localizedMessage", message)
  details.putNull("declineCode")
  details.putNull("stripeErrorCode")
  details.putNull("type")
  map.putMap("error", details)
  return map
}

fun createCanceledError(message: String? = null): WritableMap =
  createError(ErrorType.Canceled.toString(), message)

fun createMissingActivityError(): WritableMap =
  createError("Failed", "Activity doesn't exist yet. You can safely retry this method.")

fun createMissingInitError(): WritableMap =
  createError(
    ErrorType.Failed.toString(),
    "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
  )

fun createClientMismatchError(mismatch: ProcessClientGuard.ClientMismatch): WritableMap {
  val map = Arguments.createMap()
  val details = Arguments.createMap()
  details.putString("code", ErrorType.Failed.toString())
  putNullable(details, "message", mismatch.message)
  putNullable(details, "localizedMessage", mismatch.message)
  details.putNull("declineCode")
  if (mismatch.notInitialized) {
    details.putNull("stripeErrorCode")
  } else {
    details.putString("stripeErrorCode", "client_mismatch")
  }
  details.putNull("type")
  map.putMap("error", details)
  return map
}

fun createEmptyResult(): WritableMap = WritableNativeMap()

fun createResult(
  key: String,
  value: WritableMap,
): WritableMap {
  val map = Arguments.createMap()
  map.putMap(key, value)
  return map
}

fun getValOr(
  map: ReadableMap?,
  key: String,
  default: String? = "",
): String? =
  map?.let {
    if (it.hasKey(key)) it.getString(key) else default
  } ?: default

fun mapToPaymentSheetAddress(addressMap: ReadableMap?): PaymentSheet.Address? {
  if (addressMap == null) {
    return null
  }
  return PaymentSheet.Address(
    city = addressMap.getString("city"),
    country = addressMap.getString("country"),
    line1 = addressMap.getString("line1"),
    line2 = addressMap.getString("line2"),
    postalCode = addressMap.getString("postalCode"),
    state = addressMap.getString("state"),
  )
}

fun ReadableMap.getStringList(key: String): List<String>? {
  if (!hasKey(key) || getType(key) != ReadableType.Array) return null
  val array: ReadableArray = getArray(key) ?: return null
  val result = mutableListOf<String>()
  for (i in 0 until array.size()) {
    array.getString(i)?.let { result.add(it) }
  }
  return result
}

fun ReadableMap.getIntegerList(key: String): List<Int>? {
  if (!hasKey(key) || getType(key) != ReadableType.Array) return null
  val array: ReadableArray = getArray(key) ?: return null
  val result = mutableListOf<Int>()
  for (i in 0 until array.size()) {
    if (array.getType(i) == ReadableType.Number) {
      result.add(array.getInt(i))
    }
  }
  return result
}

fun mapToPreferredNetworks(networksAsInts: List<Int>?): List<CardBrand> {
  if (networksAsInts == null) {
    return emptyList()
  }
  val intToCardBrand =
    mapOf(
      0 to CardBrand.JCB,
      1 to CardBrand.AmericanExpress,
      2 to CardBrand.CartesBancaires,
      3 to CardBrand.DinersClub,
      4 to CardBrand.Discover,
      5 to CardBrand.MasterCard,
      6 to CardBrand.UnionPay,
      7 to CardBrand.Visa,
      8 to CardBrand.Unknown,
    )
  return networksAsInts.mapNotNull { intToCardBrand[it] }
}

private fun putNullable(
  map: WritableMap,
  key: String,
  value: String?,
) {
  if (value == null) {
    map.putNull(key)
  } else {
    map.putString(key, value)
  }
}
