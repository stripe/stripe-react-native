package com.reactnativestripe.financialconnections

internal object RequestChecks {
  const val US_BANK_ACCOUNT =
    "collectBankAccount currently only accepts the USBankAccount payment method type."
  const val MISSING_NAME =
    "You must provide a name when collecting US bank account details."
  const val MICRODEPOSIT_XOR =
    "You must provide either amounts OR descriptorCode, not both."
  const val CONSENT =
    "preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp."

  fun bankAccountError(
    paymentMethodType: String?,
    name: String?,
  ): String? {
    if (paymentMethodType != "USBankAccount") {
      return US_BANK_ACCOUNT
    }
    if (name.isNullOrEmpty()) {
      return MISSING_NAME
    }
    return null
  }

  fun microdepositError(
    hasAmounts: Boolean,
    amountCount: Int,
    amountsAreIntegers: Boolean,
    descriptorCode: String?,
  ): String? {
    val hasCode = !descriptorCode.isNullOrEmpty()
    if (hasAmounts == hasCode) {
      return MICRODEPOSIT_XOR
    }
    if (hasAmounts && (amountCount != 2 || !amountsAreIntegers)) {
      return "Expected 2 integers in the amounts array, but received $amountCount"
    }
    return null
  }

  fun consentError(
    present: Boolean,
    consent: String?,
    collectedAt: Double?,
  ): String? {
    if (!present) {
      return null
    }
    if (consent.isNullOrEmpty() || collectedAt == null || !collectedAt.isFinite()) {
      return CONSENT
    }
    return null
  }
}
