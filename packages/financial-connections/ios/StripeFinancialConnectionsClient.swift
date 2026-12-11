import Foundation
import React
import StripeFinancialConnections
import StripePayments
import StripeReactNativeCore
import UIKit

@objc public protocol FinancialConnectionsEventEmitter: AnyObject {
  func emitFinancialConnectionsEvent(_ body: NSDictionary)
}

private let missingInit = StripeBridgeError.missingInitMessage
private let consentError =
  "preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp."
private let usBankAccount =
  "collectBankAccount currently only accepts the USBankAccount payment method type."
private let missingName =
  "You must provide a name when collecting US bank account details."
private let microdepositXor =
  "You must provide either amounts OR descriptorCode, not both."
private let canceledFlow = "The flow has been canceled."
private let canceledBank = "Bank account collection was canceled."

func fcError(_ code: String, _ message: String) -> NSDictionary {
  StripeBridgeError.create(code, message)
}

func mismatchError(_ mismatch: ProcessClientGuard.ClientMismatch) -> NSDictionary {
  [
    "error": [
      "code": "Failed",
      "message": mismatch.message,
      "localizedMessage": mismatch.message,
      "declineCode": NSNull(),
      "stripeErrorCode": mismatch.notInitialized ? NSNull() : "client_mismatch",
      "type": NSNull(),
    ],
  ]
}

func callAPIClient(_ client: NSDictionary?, connectedAccountId: String?) -> STPAPIClient? {
  let passedKey = (client?["publishableKey"] as? String).flatMap { $0.isEmpty ? nil : $0 }
  let key = passedKey ?? (client == nil ? STPAPIClient.shared.publishableKey : nil)
  guard let key, !key.isEmpty else {
    return nil
  }
  let passedAccount = (client?["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
  let account = connectedAccountId ?? passedAccount ?? (client == nil ? STPAPIClient.shared.stripeAccount : nil)
  let api = STPAPIClient(publishableKey: key)
  api.stripeAccount = account
  api.appInfo = STPAPIClient.shared.appInfo
  return api
}

/// iOS bank account collection still presents through `STPAPIClient.shared`.
func bankAccountClientMismatch(_ client: NSDictionary?) -> NSDictionary? {
  guard let process = StripeClientHolder.process, !process.publishableKey.isEmpty else {
    return StripeBridgeError.create("Failed", StripeBridgeError.missingInitMessage)
  }
  let shared = STPAPIClient.shared
  if let drift = ProcessClientGuard.sharedDriftMismatch(
    surface: "collectBankAccount",
    sharedPublishableKey: shared.publishableKey,
    sharedStripeAccountId: shared.stripeAccount,
    against: process
  ) {
    return mismatchError(drift)
  }
  guard
    let call = ProcessClientGuard.callClientOrNull(client, against: process),
    let mismatch = ProcessClientGuard.mismatch(
      surface: "collectBankAccount",
      call: call,
      against: process
    )
  else {
    return nil
  }
  return mismatchError(mismatch)
}

@objc(StripeFinancialConnectionsClient)
public class StripeFinancialConnectionsClient: NSObject {
  @objc public static let shared = StripeFinancialConnectionsClient()
  @objc public weak var emitter: FinancialConnectionsEventEmitter?

  @objc(setForceNativeFlow:resolver:rejecter:)
  public func setForceNativeFlow(
    _ enabled: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    UserDefaults.standard.set(enabled, forKey: "FINANCIAL_CONNECTIONS_EXAMPLE_APP_ENABLE_NATIVE")
    resolve(nil)
  }

  @objc(collectAccounts:params:client:resolver:rejecter:)
  public func collectAccounts(
    _ clientSecret: String,
    params: NSDictionary,
    client: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    presentSheet(clientSecret: clientSecret, params: params, client: client, forToken: false, resolve: resolve)
  }

  @objc(collectToken:params:client:resolver:rejecter:)
  public func collectToken(
    _ clientSecret: String,
    params: NSDictionary,
    client: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    presentSheet(clientSecret: clientSecret, params: params, client: client, forToken: true, resolve: resolve)
  }

  @objc(collectBankAccount:clientSecret:params:client:resolver:rejecter:)
  public func collectBankAccount(
    _ isPaymentIntent: Bool,
    clientSecret: String,
    params: NSDictionary,
    client: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    if let mismatch = bankAccountClientMismatch(client) {
      resolve(mismatch)
      return
    }
    if (params["paymentMethodType"] as? String) != "USBankAccount" {
      resolve(fcError("Failed", usBankAccount))
      return
    }
    let billing = (params["paymentMethodData"] as? NSDictionary)?["billingDetails"] as? NSDictionary
    guard let name = billing?["name"] as? String, !name.isEmpty else {
      resolve(fcError("Failed", missingName))
      return
    }
    let consent: FinancialConnectionsPreCollectedConsent?
    do {
      consent = try readConsent(params)
    } catch {
      resolve(fcError("Failed", consentError))
      return
    }
    let collectParams = STPCollectBankAccountParams.collectUSBankAccountParams(
      with: name,
      email: billing?["email"] as? String
    )
    let returnURL = financialConnectionsReturnURL(client)
    let onEvent = eventHandler()
    let style = bankCollectorStyle(params)
    DispatchQueue.main.async {
      let presenter = FinancialConnectionsPresentation.viewController()
      let completePayment: (STPPaymentIntent?, Error?) -> Void = { intent, error in
        if let error = error {
          resolve(StripeBridgeError.create("Failed", error))
          return
        }
        guard let intent = intent else {
          resolve(fcError("Failed", "There was unexpected error while collecting bank account information."))
          return
        }
        if intent.status == .requiresPaymentMethod {
          resolve(fcError("Canceled", canceledBank))
          return
        }
        resolve(["paymentIntent": IntentResultMappers.mapFromPaymentIntent(paymentIntent: intent)])
      }
      let completeSetup: (STPSetupIntent?, Error?) -> Void = { intent, error in
        if let error = error {
          resolve(StripeBridgeError.create("Failed", error))
          return
        }
        guard let intent = intent else {
          resolve(fcError("Failed", "There was unexpected error while collecting bank account information."))
          return
        }
        if intent.status == .requiresPaymentMethod {
          resolve(fcError("Canceled", canceledBank))
          return
        }
        resolve(["setupIntent": IntentResultMappers.mapFromSetupIntent(setupIntent: intent)])
      }
      if isPaymentIntent {
        FinancialConnectionsPresentation.collectPayment(
          style, clientSecret, returnURL, collectParams, consent, presenter, onEvent, completePayment
        )
      } else {
        FinancialConnectionsPresentation.collectSetup(
          style, clientSecret, returnURL, collectParams, consent, presenter, onEvent, completeSetup
        )
      }
    }
  }

  @objc(verifyMicrodeposits:clientSecret:params:client:resolver:rejecter:)
  public func verifyMicrodeposits(
    _ isPaymentIntent: Bool,
    clientSecret: String,
    params: NSDictionary,
    client: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let apiClient = callAPIClient(client, connectedAccountId: nil) else {
      resolve(fcError("Failed", missingInit))
      return
    }
    let amounts = params["amounts"] as? [NSNumber]
    let descriptorCode = params["descriptorCode"] as? String
    let hasAmounts = amounts != nil
    let hasCode = descriptorCode?.isEmpty == false
    if hasAmounts == hasCode {
      resolve(fcError("Failed", microdepositXor))
      return
    }
    if let amounts = amounts {
      let integers = amounts.allSatisfy { $0.doubleValue.rounded() == $0.doubleValue }
      if amounts.count != 2 || !integers {
        resolve(fcError("Failed", "Expected 2 integers in the amounts array, but received \(amounts.count)"))
        return
      }
      if isPaymentIntent {
        FinancialConnectionsPresentation.verifyPaymentAmounts(
          apiClient, clientSecret, amounts[0].intValue, amounts[1].intValue
        ) { intent, error in
          self.finishPayment(intent, error, resolve)
        }
      } else {
        FinancialConnectionsPresentation.verifySetupAmounts(
          apiClient, clientSecret, amounts[0].intValue, amounts[1].intValue
        ) { intent, error in
          self.finishSetup(intent, error, resolve)
        }
      }
      return
    }
    let code = descriptorCode ?? ""
    if isPaymentIntent {
      FinancialConnectionsPresentation.verifyPaymentDescriptor(apiClient, clientSecret, code) { intent, error in
        self.finishPayment(intent, error, resolve)
      }
    } else {
      FinancialConnectionsPresentation.verifySetupDescriptor(apiClient, clientSecret, code) { intent, error in
        self.finishSetup(intent, error, resolve)
      }
    }
  }

  func presentSheet(
    clientSecret: String,
    params: NSDictionary,
    client: NSDictionary?,
    forToken: Bool,
    resolve: @escaping RCTPromiseResolveBlock
  ) {
    let connectedAccountId = params["connectedAccountId"] as? String
    guard let apiClient = callAPIClient(client, connectedAccountId: connectedAccountId) else {
      resolve(fcError("Failed", missingInit))
      return
    }
    let consent: FinancialConnectionsPreCollectedConsent?
    do {
      consent = try readConsent(params)
    } catch {
      resolve(fcError("Failed", consentError))
      return
    }
    let returnURL = financialConnectionsReturnURL(client)
    let configuration = sheetConfiguration(params)
    let onEvent = eventHandler()
    DispatchQueue.main.async {
      let presenter = FinancialConnectionsPresentation.viewController()
      if forToken {
        FinancialConnectionsPresentation.presentToken(
          clientSecret, returnURL, configuration, consent, onEvent, presenter, apiClient
        ) { result in
          switch result {
          case .completed(result: let completed):
            resolve([
              "session": mapSession(completed.session),
              "token": mapToken(completed.token),
            ])
          case .canceled:
            resolve(fcError("Canceled", canceledFlow))
          case .failed(let error):
            resolve(StripeBridgeError.create("Failed", error))
          }
        }
      } else {
        FinancialConnectionsPresentation.presentSession(
          clientSecret, returnURL, configuration, consent, onEvent, presenter, apiClient
        ) { result in
          switch result {
          case .completed(session: let session):
            resolve(["session": mapSession(session)])
          case .canceled:
            resolve(fcError("Canceled", canceledFlow))
          case .failed(let error):
            resolve(StripeBridgeError.create("Failed", error))
          }
        }
      }
    }
  }

  func finishPayment(
    _ intent: STPPaymentIntent?,
    _ error: Error?,
    _ resolve: @escaping RCTPromiseResolveBlock
  ) {
    if let error = error {
      resolve(StripeBridgeError.create("Failed", error))
      return
    }
    guard let intent = intent else {
      resolve(fcError("Failed", "Failed to verify microdeposits"))
      return
    }
    resolve(["paymentIntent": IntentResultMappers.mapFromPaymentIntent(paymentIntent: intent)])
  }

  func finishSetup(
    _ intent: STPSetupIntent?,
    _ error: Error?,
    _ resolve: @escaping RCTPromiseResolveBlock
  ) {
    if let error = error {
      resolve(StripeBridgeError.create("Failed", error))
      return
    }
    guard let intent = intent else {
      resolve(fcError("Failed", "Failed to verify microdeposits"))
      return
    }
    resolve(["setupIntent": IntentResultMappers.mapFromSetupIntent(setupIntent: intent)])
  }

  func eventHandler() -> (FinancialConnectionsEvent) -> Void {
    { [weak self] event in
      self?.emitter?.emitFinancialConnectionsEvent(mapEvent(event))
    }
  }
}

private struct ConsentParseError: Error {}

internal enum FinancialConnectionsPresentation {
  static var viewController: () -> UIViewController = {
    financialConnectionsPresenter()
  }
  static var presentSession: (
    String,
    String?,
    FinancialConnectionsSheet.Configuration,
    FinancialConnectionsPreCollectedConsent?,
    @escaping (FinancialConnectionsEvent) -> Void,
    UIViewController,
    STPAPIClient,
    @escaping (FinancialConnectionsSheet.Result) -> Void
  ) -> Void = { clientSecret, returnURL, configuration, consent, onEvent, presenter, apiClient, completion in
    let sheet = FinancialConnectionsSheet(
      financialConnectionsSessionClientSecret: clientSecret,
      returnURL: returnURL,
      configuration: configuration
    )
    sheet.apiClient = apiClient
    sheet.onEvent = onEvent
    sheet.present(from: presenter, preCollectedConsent: consent, completion: completion)
  }
  static var presentToken: (
    String,
    String?,
    FinancialConnectionsSheet.Configuration,
    FinancialConnectionsPreCollectedConsent?,
    @escaping (FinancialConnectionsEvent) -> Void,
    UIViewController,
    STPAPIClient,
    @escaping (FinancialConnectionsSheet.TokenResult) -> Void
  ) -> Void = { clientSecret, returnURL, configuration, consent, onEvent, presenter, apiClient, completion in
    let sheet = FinancialConnectionsSheet(
      financialConnectionsSessionClientSecret: clientSecret,
      returnURL: returnURL,
      configuration: configuration
    )
    sheet.apiClient = apiClient
    sheet.onEvent = onEvent
    sheet.presentForToken(from: presenter, preCollectedConsent: consent, completion: completion)
  }
  static var collectPayment: (
    STPBankAccountCollectorUserInterfaceStyle,
    String,
    String?,
    STPCollectBankAccountParams,
    FinancialConnectionsPreCollectedConsent?,
    UIViewController,
    @escaping (FinancialConnectionsEvent) -> Void,
    @escaping (STPPaymentIntent?, Error?) -> Void
  ) -> Void = { style, clientSecret, returnURL, params, consent, presenter, onEvent, completion in
    STPBankAccountCollector(style: style).collectBankAccountForPayment(
      clientSecret: clientSecret,
      returnURL: returnURL,
      params: params,
      preCollectedConsent: consent,
      from: presenter,
      onEvent: onEvent,
      completion: completion
    )
  }
  static var collectSetup: (
    STPBankAccountCollectorUserInterfaceStyle,
    String,
    String?,
    STPCollectBankAccountParams,
    FinancialConnectionsPreCollectedConsent?,
    UIViewController,
    @escaping (FinancialConnectionsEvent) -> Void,
    @escaping (STPSetupIntent?, Error?) -> Void
  ) -> Void = { style, clientSecret, returnURL, params, consent, presenter, onEvent, completion in
    STPBankAccountCollector(style: style).collectBankAccountForSetup(
      clientSecret: clientSecret,
      returnURL: returnURL,
      params: params,
      preCollectedConsent: consent,
      from: presenter,
      onEvent: onEvent,
      completion: completion
    )
  }
  static var verifyPaymentAmounts: (
    STPAPIClient, String, Int, Int, @escaping (STPPaymentIntent?, Error?) -> Void
  ) -> Void = { apiClient, clientSecret, first, second, completion in
    apiClient.verifyPaymentIntentWithMicrodeposits(
      clientSecret: clientSecret,
      firstAmount: first,
      secondAmount: second,
      completion: completion
    )
  }
  static var verifySetupAmounts: (
    STPAPIClient, String, Int, Int, @escaping (STPSetupIntent?, Error?) -> Void
  ) -> Void = { apiClient, clientSecret, first, second, completion in
    apiClient.verifySetupIntentWithMicrodeposits(
      clientSecret: clientSecret,
      firstAmount: first,
      secondAmount: second,
      completion: completion
    )
  }
  static var verifyPaymentDescriptor: (
    STPAPIClient, String, String, @escaping (STPPaymentIntent?, Error?) -> Void
  ) -> Void = { apiClient, clientSecret, code, completion in
    apiClient.verifyPaymentIntentWithMicrodeposits(
      clientSecret: clientSecret,
      descriptorCode: code,
      completion: completion
    )
  }
  static var verifySetupDescriptor: (
    STPAPIClient, String, String, @escaping (STPSetupIntent?, Error?) -> Void
  ) -> Void = { apiClient, clientSecret, code, completion in
    apiClient.verifySetupIntentWithMicrodeposits(
      clientSecret: clientSecret,
      descriptorCode: code,
      completion: completion
    )
  }
}

func readConsent(_ params: NSDictionary) throws -> FinancialConnectionsPreCollectedConsent? {
  guard let value = params["preCollectedConsent"] as? NSDictionary else {
    return nil
  }
  guard
    let consent = value["consent"] as? String,
    !consent.isEmpty,
    let collectedAt = value["collectedAt"] as? NSNumber
  else {
    throw ConsentParseError()
  }
  return FinancialConnectionsPreCollectedConsent(consent: consent, collectedAt: collectedAt.intValue)
}

func financialConnectionsReturnURL(_ client: NSDictionary?) -> String? {
  let passed = (client?["urlScheme"] as? String).flatMap { $0.isEmpty ? nil : $0 }
  guard let scheme = passed ?? StripeClientHolder.urlScheme, !scheme.isEmpty else {
    return nil
  }
  return scheme + "://financial_connections_redirect"
}

func sheetConfiguration(_ params: NSDictionary) -> FinancialConnectionsSheet.Configuration {
  let style: FinancialConnectionsSheet.Configuration.UserInterfaceStyle
  switch params["style"] as? String {
  case "alwaysLight":
    style = .alwaysLight
  case "alwaysDark":
    style = .alwaysDark
  default:
    style = .automatic
  }
  return FinancialConnectionsSheet.Configuration(style: style)
}

func bankCollectorStyle(_ params: NSDictionary) -> STPBankAccountCollectorUserInterfaceStyle {
  switch params["style"] as? String {
  case "alwaysLight":
    return .alwaysLight
  case "alwaysDark":
    return .alwaysDark
  default:
    return .automatic
  }
}

func financialConnectionsPresenter() -> UIViewController {
  let root =
    UIApplication.shared.connectedScenes
    .compactMap { $0 as? UIWindowScene }
    .flatMap { $0.windows }
    .first { $0.isKeyWindow }?
    .rootViewController ?? UIViewController()
  var presenter = root
  while let presented = presenter.presentedViewController {
    presenter = presented
  }
  return presenter
}

func mapEvent(_ event: FinancialConnectionsEvent) -> NSDictionary {
  var metadata: [String: Any] = [:]
  if let manualEntry = event.metadata.manualEntry {
    metadata["manualEntry"] = manualEntry
  }
  if let institutionName = event.metadata.institutionName {
    metadata["institutionName"] = institutionName
  }
  if let errorCode = event.metadata.errorCode {
    metadata["errorCode"] = errorCode.rawValue
  }
  return [
    "name": event.name.rawValue,
    "financialConnectionsSessionId": event.financialConnectionsSessionId,
    "metadata": metadata,
  ]
}

func mapSession(_ session: StripeAPI.FinancialConnectionsSession) -> NSDictionary {
  [
    "id": session.id,
    "clientSecret": session.clientSecret,
    "livemode": session.livemode,
    "accounts": session.accounts.data.map { account in
      [
        "id": account.id,
        "livemode": account.livemode,
        "displayName": account.displayName ?? NSNull(),
        "status": mapAccountStatus(account.status),
        "institutionName": account.institutionName,
        "last4": account.last4 ?? NSNull(),
        "created": account.created * 1000,
        "balance": mapAccountBalance(account.balance) ?? NSNull(),
        "balanceRefresh": mapAccountBalanceRefresh(account.balanceRefresh) ?? NSNull(),
        "category": mapAccountCategory(account.category),
        "subcategory": mapAccountSubcategory(account.subcategory),
        "permissions": account.permissions?.map { mapAccountPermission($0) } ?? NSNull(),
        "supportedPaymentMethodTypes": account.supportedPaymentMethodTypes.map {
          mapSupportedPaymentMethod($0)
        },
      ] as [String: Any]
    },
  ]
}

func mapToken(_ token: StripeAPI.BankAccountToken?) -> NSDictionary {
  [
    "bankAccount": mapBankAccount(token?.bankAccount) ?? NSNull(),
    "livemode": token?.livemode ?? false,
    "id": token?.id ?? NSNull(),
    "used": token?.used ?? false,
    "type": "BankAccount",
    "created": NSNull(),
  ]
}

func mapBankAccount(
  _ bankAccount: StripeAPI.BankAccountToken.BankAccount?
) -> NSDictionary? {
  guard let bankAccount = bankAccount else {
    return nil
  }
  let status = bankAccount.status
  let capitalized = status.prefix(1).uppercased() + status.lowercased().dropFirst()
  return [
    "id": bankAccount.id,
    "bankName": bankAccount.bankName ?? NSNull(),
    "accountHolderName": bankAccount.accountHolderName ?? NSNull(),
    "accountHolderType": NSNull(),
    "currency": bankAccount.currency,
    "country": bankAccount.country,
    "routingNumber": bankAccount.routingNumber ?? NSNull(),
    "fingerprint": bankAccount.fingerprint ?? NSNull(),
    "last4": bankAccount.last4,
    "status": capitalized,
  ]
}

func mapAccountBalance(
  _ balance: StripeAPI.FinancialConnectionsAccount.Balance?
) -> NSDictionary? {
  guard let balance = balance else {
    return nil
  }
  return [
    "asOf": balance.asOf * 1000,
    "type": mapBalanceType(balance.type),
    "cash": ["available": balance.cash?.available],
    "credit": ["used": balance.credit?.used],
    "current": balance.current,
  ]
}

func mapAccountBalanceRefresh(
  _ balanceRefresh: StripeAPI.FinancialConnectionsAccount.BalanceRefresh?
) -> NSDictionary? {
  guard let balanceRefresh = balanceRefresh else {
    return nil
  }
  return [
    "status": mapBalanceRefreshStatus(balanceRefresh.status),
    "lastAttemptedAt": balanceRefresh.lastAttemptedAt * 1000,
  ]
}

func mapAccountStatus(_ status: StripeAPI.FinancialConnectionsAccount.Status) -> String {
  switch status {
  case .active: return "active"
  case .inactive: return "inactive"
  case .disconnected: return "disconnected"
  case .unparsable: return "unparsable"
  }
}

func mapAccountCategory(
  _ category: StripeAPI.FinancialConnectionsAccount.Category
) -> String {
  switch category {
  case .cash: return "cash"
  case .credit: return "credit"
  case .investment: return "investment"
  case .other: return "other"
  case .unparsable: return "unparsable"
  }
}

func mapAccountSubcategory(
  _ subcategory: StripeAPI.FinancialConnectionsAccount.Subcategory
) -> String {
  switch subcategory {
  case .savings: return "savings"
  case .mortgage: return "mortgage"
  case .checking: return "checking"
  case .creditCard: return "creditCard"
  case .lineOfCredit: return "lineOfCredit"
  case .other: return "other"
  case .unparsable: return "unparsable"
  }
}

func mapAccountPermission(
  _ permission: StripeAPI.FinancialConnectionsAccount.Permissions
) -> String {
  switch permission {
  case .transactions: return "transactions"
  case .ownership: return "ownership"
  case .paymentMethod: return "paymentMethod"
  case .accountNumbers: return "accountNumbers"
  case .balances: return "balances"
  case .unparsable: return "unparsable"
  }
}

func mapSupportedPaymentMethod(
  _ type: StripeAPI.FinancialConnectionsAccount.SupportedPaymentMethodTypes
) -> String {
  switch type {
  case .usBankAccount: return "usBankAccount"
  case .link: return "link"
  case .unparsable: return "unparsable"
  }
}

func mapBalanceType(
  _ type: StripeAPI.FinancialConnectionsAccount.Balance.ModelType
) -> String {
  switch type {
  case .cash: return "cash"
  case .credit: return "credit"
  case .unparsable: return "unparsable"
  }
}

func mapBalanceRefreshStatus(
  _ status: StripeAPI.FinancialConnectionsAccount.BalanceRefresh.Status
) -> String {
  switch status {
  case .succeeded: return "succeeded"
  case .pending: return "pending"
  case .failed: return "failed"
  case .unparsable: return "unparsable"
  }
}
