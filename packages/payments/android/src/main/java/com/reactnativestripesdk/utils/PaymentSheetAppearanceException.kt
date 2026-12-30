package com.reactnativestripesdk.utils

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap

/**
 * PaymentSheetAppearanceException moved from root Errors.kt. createMissingActivityError
 * is copied because the payments module cannot call the root helper.
 */
class PaymentSheetAppearanceException(
  message: String,
) : Exception(message)

internal fun createMissingActivityError(): WritableMap {
  val map: WritableMap = Arguments.createMap()
  val details: WritableMap = Arguments.createMap()
  details.putString("code", "Failed")
  details.putString("message", "Activity doesn't exist yet. You can safely retry this method.")
  details.putString("localizedMessage", null)
  details.putString("declineCode", null)
  details.putString("type", null)
  details.putString("stripeErrorCode", null)
  map.putMap("error", details)
  return map
}
