package com.reactnativestripe.financialconnections

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.stripe.android.financialconnections.model.Balance
import com.stripe.android.financialconnections.model.BalanceRefresh
import com.stripe.android.financialconnections.model.FinancialConnectionsAccount
import com.stripe.android.financialconnections.model.FinancialConnectionsAccountList
import com.stripe.android.financialconnections.model.FinancialConnectionsSession
import com.stripe.android.model.Token

private const val SECONDS_TO_MILLIS = 1000.0

internal object ReactMaps {
  var newMap: () -> WritableMap = { Arguments.createMap() }
  var newArray: () -> WritableArray = { Arguments.createArray() }

  fun map(): WritableMap = newMap()

  fun array(): WritableArray = newArray()
}

internal object FinancialConnectionsMappers {
  internal fun mapSession(session: FinancialConnectionsSession): WritableMap =
    ReactMaps.map().apply {
      putString("id", session.id)
      putString("clientSecret", session.clientSecret)
      putBoolean("livemode", session.livemode)
      putArray("accounts", mapAccounts(session.accounts))
    }

  internal fun mapAccounts(accounts: FinancialConnectionsAccountList): ReadableArray {
    val results = ReactMaps.array()
    for (account in accounts.data) {
      val map = ReactMaps.map()
      map.putString("id", account.id)
      map.putBoolean("livemode", account.livemode)
      map.putString("displayName", account.displayName)
      map.putString("status", mapAccountStatus(account.status))
      map.putString("institutionName", account.institutionName)
      map.putString("last4", account.last4)
      map.putDouble("created", account.created * SECONDS_TO_MILLIS)
      map.putMap("balance", mapBalance(account.balance))
      map.putMap("balanceRefresh", mapBalanceRefresh(account.balanceRefresh))
      map.putString("category", mapAccountCategory(account.category))
      map.putString("subcategory", mapAccountSubcategory(account.subcategory))
      map.putArray("permissions", stringArray(account.permissions?.map { mapAccountPermission(it) }))
      map.putArray(
        "supportedPaymentMethodTypes",
        stringArray(account.supportedPaymentMethodTypes.map { mapSupportedPaymentMethod(it) }),
      )
      results.pushMap(map)
    }
    return results
  }

  internal fun mapBalance(balance: Balance?): WritableMap? {
    if (balance == null) {
      return null
    }
    return ReactMaps.map().apply {
      putDouble("asOf", balance.asOf * SECONDS_TO_MILLIS)
      putString("type", mapBalanceType(balance.type))
      putMap("current", intMap(balance.current))
      putMap(
        "cash",
        ReactMaps.map().apply { putMap("available", intMap(balance.cash?.available)) },
      )
      putMap(
        "credit",
        ReactMaps.map().apply { putMap("used", intMap(balance.credit?.used)) },
      )
    }
  }

  internal fun mapBalanceRefresh(balanceRefresh: BalanceRefresh?): WritableMap? {
    if (balanceRefresh == null) {
      return null
    }
    return ReactMaps.map().apply {
      putString("status", mapBalanceRefreshStatus(balanceRefresh.status))
      putDouble("lastAttemptedAt", balanceRefresh.lastAttemptedAt * SECONDS_TO_MILLIS)
    }
  }

  internal fun mapToken(token: Token): WritableMap =
    ReactMaps.map().apply {
      putString("id", token.id)
      putBoolean("livemode", token.livemode)
      putBoolean("used", token.used)
      putString("type", "BankAccount")
      putDouble("created", token.created.time.toDouble())
      val bank = token.bankAccount
      if (bank == null) {
        putNull("bankAccount")
      } else {
        putMap(
          "bankAccount",
          ReactMaps.map().apply {
            putString("id", bank.id)
            putString("bankName", bank.bankName)
            putString("accountHolderName", bank.accountHolderName)
            putString("accountHolderType", mapBankHolderType(bank.accountHolderType))
            putString("currency", bank.currency)
            putString("country", bank.countryCode)
            putString("routingNumber", bank.routingNumber)
            putString("fingerprint", bank.fingerprint)
            putString("status", mapBankStatus(bank.status))
            putString("last4", bank.last4)
          },
        )
      }
    }

  internal fun mapAccountStatus(status: FinancialConnectionsAccount.Status): String =
    when (status) {
      FinancialConnectionsAccount.Status.ACTIVE -> "active"
      FinancialConnectionsAccount.Status.DISCONNECTED -> "disconnected"
      FinancialConnectionsAccount.Status.INACTIVE -> "inactive"
      FinancialConnectionsAccount.Status.UNKNOWN -> "unparsable"
    }

  internal fun mapAccountCategory(category: FinancialConnectionsAccount.Category): String =
    when (category) {
      FinancialConnectionsAccount.Category.CASH -> "cash"
      FinancialConnectionsAccount.Category.CREDIT -> "credit"
      FinancialConnectionsAccount.Category.INVESTMENT -> "investment"
      FinancialConnectionsAccount.Category.OTHER -> "other"
      FinancialConnectionsAccount.Category.UNKNOWN -> "unparsable"
    }

  internal fun mapAccountSubcategory(subcategory: FinancialConnectionsAccount.Subcategory): String =
    when (subcategory) {
      FinancialConnectionsAccount.Subcategory.CHECKING -> "checking"
      FinancialConnectionsAccount.Subcategory.CREDIT_CARD -> "creditCard"
      FinancialConnectionsAccount.Subcategory.LINE_OF_CREDIT -> "lineOfCredit"
      FinancialConnectionsAccount.Subcategory.MORTGAGE -> "mortgage"
      FinancialConnectionsAccount.Subcategory.OTHER -> "other"
      FinancialConnectionsAccount.Subcategory.SAVINGS -> "savings"
      FinancialConnectionsAccount.Subcategory.UNKNOWN -> "unparsable"
    }

  internal fun mapAccountPermission(permission: FinancialConnectionsAccount.Permissions): String =
    when (permission) {
      FinancialConnectionsAccount.Permissions.PAYMENT_METHOD -> "paymentMethod"
      FinancialConnectionsAccount.Permissions.BALANCES -> "balances"
      FinancialConnectionsAccount.Permissions.OWNERSHIP -> "ownership"
      FinancialConnectionsAccount.Permissions.TRANSACTIONS -> "transactions"
      FinancialConnectionsAccount.Permissions.ACCOUNT_NUMBERS -> "accountNumbers"
      FinancialConnectionsAccount.Permissions.UNKNOWN -> "unparsable"
    }

  internal fun mapSupportedPaymentMethod(
    type: FinancialConnectionsAccount.SupportedPaymentMethodTypes,
  ): String =
    when (type) {
      FinancialConnectionsAccount.SupportedPaymentMethodTypes.US_BANK_ACCOUNT -> "usBankAccount"
      FinancialConnectionsAccount.SupportedPaymentMethodTypes.LINK -> "link"
      FinancialConnectionsAccount.SupportedPaymentMethodTypes.UNKNOWN -> "unparsable"
    }

  internal fun mapBankHolderType(type: com.stripe.android.model.BankAccount.Type?): String =
    when (type) {
      com.stripe.android.model.BankAccount.Type.Company -> "Company"
      com.stripe.android.model.BankAccount.Type.Individual -> "Individual"
      else -> "Unknown"
    }

  internal fun mapBankStatus(status: com.stripe.android.model.BankAccount.Status?): String =
    when (status) {
      com.stripe.android.model.BankAccount.Status.Errored -> "Errored"
      com.stripe.android.model.BankAccount.Status.New -> "New"
      com.stripe.android.model.BankAccount.Status.Validated -> "Validated"
      com.stripe.android.model.BankAccount.Status.VerificationFailed -> "VerificationFailed"
      com.stripe.android.model.BankAccount.Status.Verified -> "Verified"
      else -> "Unknown"
    }

  internal fun mapBalanceType(type: Balance.Type): String =
    when (type) {
      Balance.Type.CASH -> "cash"
      Balance.Type.CREDIT -> "credit"
      Balance.Type.UNKNOWN -> "unparsable"
    }

  internal fun mapBalanceRefreshStatus(status: BalanceRefresh.BalanceRefreshStatus?): String =
    when (status) {
      BalanceRefresh.BalanceRefreshStatus.SUCCEEDED -> "succeeded"
      BalanceRefresh.BalanceRefreshStatus.FAILED -> "failed"
      BalanceRefresh.BalanceRefreshStatus.PENDING -> "pending"
      BalanceRefresh.BalanceRefreshStatus.UNKNOWN -> "unparsable"
      null -> "null"
    }

  internal fun stringArray(values: List<String>?): WritableArray {
    val array = ReactMaps.array()
    values?.forEach { array.pushString(it) }
    return array
  }

  internal fun intMap(values: Map<String, Int>?): WritableMap {
    val map = ReactMaps.map()
    values?.forEach { (key, value) -> map.putInt(key, value) }
    return map
  }
}
