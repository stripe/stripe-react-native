package com.reactnativestripe.issuing

internal data class Eligibility(
  val canAddCard: Boolean = false,
  val status: String? = null,
)

internal fun decideEligibility(
  supportsTapToPay: Boolean,
  nfcEnabled: Boolean,
  tapAndPayAvailable: Boolean,
  hasTarget: Boolean,
  tokenStatus: String? = null,
): Eligibility {
  if (supportsTapToPay && !nfcEnabled) {
    return Eligibility(canAddCard = false, status = "UNSUPPORTED_DEVICE")
  }
  if (!tapAndPayAvailable) {
    return Eligibility(canAddCard = false, status = "MISSING_CONFIGURATION")
  }
  // An inactive wallet token is the yellow path: the button must still run
  // tokenize. CARD_ALREADY_EXISTS is only an active token with no eligible
  // tokenization target.
  if (hasTarget || (tokenStatus != null && tokenStatus != "TOKEN_STATE_ACTIVE")) {
    return Eligibility(canAddCard = true)
  }
  if (tokenStatus == "TOKEN_STATE_ACTIVE") {
    return Eligibility(canAddCard = false, status = "CARD_ALREADY_EXISTS")
  }
  return Eligibility(canAddCard = false)
}

internal const val PROVISION_BUTTON_CLASS =
  "com.google.android.gms.tapandpay.issuer.view.ProvisionButton"

internal const val DISPLAY_MODE_PRIMARY = 0
internal const val DISPLAY_MODE_CONDENSED = 1

internal fun provisionButtonDisplayMode(displayMode: String?): Int =
  if (displayMode == "condensed") DISPLAY_MODE_CONDENSED else DISPLAY_MODE_PRIMARY

internal sealed class ProvisionEvent {
  data object Ignore : ProvisionEvent()

  data object Completed : ProvisionEvent()

  data object Canceled : ProvisionEvent()

  data class Failed(
    val message: String,
  ) : ProvisionEvent()

  data class Tokenize(
    val tokenReferenceId: String,
    val tokenServiceProvider: Int,
    val network: Int,
    val displayName: String,
  ) : ProvisionEvent()
}

internal fun provisionEvent(
  requestCode: Int,
  resultCode: Int,
  pushRequestCode: Int,
  tokenizeRequestCode: Int,
  pushErrorCode: Int,
  successCode: Int,
  tokenId: String?,
  tokenServiceProvider: Int,
  network: Int,
  displayName: String,
  errorMessage: String?,
  canceledCode: Int = 0,
): ProvisionEvent {
  if (requestCode == tokenizeRequestCode) {
    return when (resultCode) {
      successCode -> ProvisionEvent.Completed
      canceledCode -> ProvisionEvent.Canceled
      else -> ProvisionEvent.Failed("Failed to verify identity.")
    }
  }
  if (requestCode != pushRequestCode) {
    return ProvisionEvent.Ignore
  }
  if (resultCode == pushErrorCode) {
    return ProvisionEvent.Failed(errorMessage ?: "Push provisioning failed.")
  }
  if (resultCode != successCode) {
    return ProvisionEvent.Canceled
  }
  if (tokenId == null) {
    return ProvisionEvent.Completed
  }
  if (tokenId.isBlank()) {
    return ProvisionEvent.Failed(
      "Token object passed to `<AddToWalletButton />` is missing the `id` field.",
    )
  }
  return ProvisionEvent.Tokenize(tokenId, tokenServiceProvider, network, displayName)
}
