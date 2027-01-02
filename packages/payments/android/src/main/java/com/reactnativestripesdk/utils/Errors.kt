package com.reactnativestripesdk.utils

enum class ConfirmPaymentErrorType {
  Failed,
  Canceled,
  Unknown,
}

enum class CreateTokenErrorType {
  Failed,
}

enum class ConfirmSetupIntentErrorType {
  Failed,
  Canceled,
  Unknown,
}

enum class RetrievePaymentIntentErrorType {
  Unknown,
}

enum class RetrieveSetupIntentErrorType {
  Unknown,
}

enum class PaymentSheetErrorType {
  Failed,
  Canceled,
  Timeout,
}

enum class GooglePayErrorType {
  Failed,
  Canceled,
}

class PaymentSheetException(
  message: String,
) : Exception(message)

class PaymentMethodMessagingElementAppearanceException(
  message: String,
) : Exception(message)

class PaymentMethodMessagingElementConfigurationException(
  message: String,
) : Exception(message)
