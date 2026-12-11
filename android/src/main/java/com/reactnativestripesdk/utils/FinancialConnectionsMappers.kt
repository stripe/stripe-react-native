package com.reactnativestripesdk.utils

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import com.stripe.android.financialconnections.FinancialConnectionsPreCollectedConsent
import com.stripe.android.financialconnections.analytics.FinancialConnectionsEvent

internal fun mapToPreCollectedConsent(params: ReadableMap): Result<FinancialConnectionsPreCollectedConsent?> {
  val consentMap = params.getMap("preCollectedConsent") ?: return Result.success(null)
  val consent = consentMap.getString("consent")
  val hasNumericCollectedAt =
    consentMap.hasKey("collectedAt") && consentMap.getType("collectedAt") == ReadableType.Number
  if (consent.isNullOrEmpty() || !hasNumericCollectedAt) {
    return Result.failure(
      IllegalArgumentException(
        "preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.",
      ),
    )
  }
  return Result.success(
    FinancialConnectionsPreCollectedConsent(
      consent = consent,
      collectedAt = consentMap.getDouble("collectedAt").toLong(),
    ),
  )
}

internal fun mapFromFinancialConnectionsEvent(event: FinancialConnectionsEvent): WritableMap =
  Arguments.createMap().apply {
    putString("name", event.name.value)
    putString("financialConnectionsSessionId", event.financialConnectionsSessionId)
    putMap(
      "metadata",
      Arguments.createMap().apply {
        putMetadata("institutionName", event.metadata.institutionName)
        putMetadata("manualEntry", event.metadata.manualEntry)
        putMetadata("errorCode", mapFinancialConnectionsEventErrorCode(event.metadata.errorCode))
      },
    )
  }

internal fun mapFinancialConnectionsEventErrorCode(
  errorCode: FinancialConnectionsEvent.ErrorCode?,
): String? = errorCode?.value

private fun WritableMap.putMetadata(key: String, value: Any?) {
  when (value) {
    null -> putNull(key)
    is Boolean -> putBoolean(key, value)
    is String -> putString(key, value)
    else -> putString(key, value.toString())
  }
}
