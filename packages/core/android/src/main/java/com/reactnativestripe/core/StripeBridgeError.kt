package com.reactnativestripe.core

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.stripe.android.core.exception.APIException
import com.stripe.android.core.exception.AuthenticationException
import com.stripe.android.core.exception.InvalidRequestException
import com.stripe.android.core.exception.StripeException
import com.stripe.android.exception.CardException

const val MISSING_INIT_MESSAGE =
  "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."

fun createError(
  code: String,
  message: String?,
): WritableMap = mapError(code, message, message, null, null, null)

fun createError(
  code: String,
  error: Exception,
): WritableMap =
  when (error) {
    is CardException ->
      mapError(
        code,
        error.message,
        error.localizedMessage,
        error.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is InvalidRequestException ->
      mapError(
        code,
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is AuthenticationException ->
      mapError(
        code,
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is APIException ->
      mapError(
        code,
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    is StripeException ->
      mapError(
        code,
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
      )
    else -> mapError(code, error.message, error.localizedMessage.orEmpty(), null, null, null)
  }

fun createError(
  code: String,
  error: Throwable,
): WritableMap {
  (error as? Exception)?.let {
    return createError(code, it)
  }
  return mapError(code, error.message, error.localizedMessage, null, null, null)
}

private fun mapError(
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
  putNullableString(details, "message", message)
  putNullableString(details, "localizedMessage", localizedMessage)
  putNullableString(details, "declineCode", declineCode)
  putNullableString(details, "type", type)
  putNullableString(details, "stripeErrorCode", stripeErrorCode)
  map.putMap("error", details)
  return map
}

private fun putNullableString(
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
