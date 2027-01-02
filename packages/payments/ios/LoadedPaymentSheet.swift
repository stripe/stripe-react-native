import Foundation
import React
@_spi(ReactNativeSDK) import StripePaymentSheet
import UIKit

enum PaymentSheetFlowControllerCreateInput {
    case paymentIntent(String, PaymentSheet.Configuration)
    case setupIntent(String, PaymentSheet.Configuration)
    case intentConfiguration(PaymentSheet.IntentConfiguration, PaymentSheet.Configuration)
}

/// The operations Payment Sheet present and confirm need from a Flow Controller.
protocol PaymentSheetFlowControlling: AnyObject {
    func paymentOptionResult() -> NSDictionary?
    func presentPaymentOptions(from viewController: UIViewController, completion: @escaping (Bool) -> Void)
    func confirm(from viewController: UIViewController, completion: @escaping (PaymentSheetResult) -> Void)
    func update(intentConfiguration: PaymentSheet.IntentConfiguration, completion: @escaping (Error?) -> Void)
}

final class StripePaymentSheetFlowController: PaymentSheetFlowControlling {
    let controller: PaymentSheet.FlowController

    init(_ controller: PaymentSheet.FlowController) {
        self.controller = controller
    }

    func paymentOptionResult() -> NSDictionary? {
        guard let paymentOption = controller.paymentOption else { return nil }
        return [
            "label": paymentOption.label,
            "image": paymentOption.image.pngData()?.base64EncodedString() ?? "",
        ]
    }

    func presentPaymentOptions(from viewController: UIViewController, completion: @escaping (Bool) -> Void) {
        controller.presentPaymentOptions(from: viewController, completion: completion)
    }

    func confirm(from viewController: UIViewController, completion: @escaping (PaymentSheetResult) -> Void) {
        controller.confirm(from: viewController, completion: completion)
    }

    func update(intentConfiguration: PaymentSheet.IntentConfiguration, completion: @escaping (Error?) -> Void) {
        controller.update(intentConfiguration: intentConfiguration, completion: completion)
    }
}

/// Holds the one loaded Payment Sheet or Flow Controller, and the promises of loads still waiting.
final class LoadedPaymentSheet {
    final class Load {}

    private let lock = NSLock()
    private var currentLoad: Load?
    private var _sheet: PaymentSheet?
    private var _flowController: PaymentSheetFlowControlling?
    private var _waiting: [(resolve: RCTPromiseResolveBlock, sheetId: String?)] = []
    private var _sheetId: String?

    var sheet: PaymentSheet? {
        lock.lock()
        defer { lock.unlock() }
        return _sheet
    }

    var flowController: PaymentSheetFlowControlling? {
        lock.lock()
        defer { lock.unlock() }
        return _flowController
    }

    var sheetId: String? {
        lock.lock()
        defer { lock.unlock() }
        return _sheetId
    }

    func matchesSheetId(_ sheetId: String?) -> Bool {
        self.sheetId == sheetId
    }

    /// Starts a load. Same-id promises wait for the newest answer. Other ids are returned to answer now.
    func beginLoad(_ resolve: @escaping RCTPromiseResolveBlock, sheetId: String?) -> (Load, [RCTPromiseResolveBlock]) {
        lock.lock()
        defer { lock.unlock() }
        let replaced = _waiting.filter { $0.sheetId != sheetId }.map(\.resolve)
        _waiting.removeAll { $0.sheetId != sheetId }
        let load = Load()
        currentLoad = load
        _waiting.append((resolve, sheetId))
        return (load, replaced)
    }

    /// Ends a failed load and keeps the loaded sheet. Returns the promises to answer: none if a newer load started.
    func failLoad(_ load: Load) -> [RCTPromiseResolveBlock] {
        lock.lock()
        defer { lock.unlock() }
        return currentLoad === load ? takeWaiting() : []
    }

    /// Ends every load, so a late result installs nothing. Returns the promises to answer.
    func cancelLoads() -> [RCTPromiseResolveBlock] {
        lock.lock()
        defer { lock.unlock() }
        currentLoad = nil
        return takeWaiting()
    }

    func installSheet(_ sheet: PaymentSheet, load: Load, sheetId: String? = nil) -> [RCTPromiseResolveBlock] {
        lock.lock()
        defer { lock.unlock() }
        guard currentLoad === load else { return [] }
        _sheet = sheet
        _flowController = nil
        _sheetId = sheetId
        return takeWaiting()
    }

    func installFlowController(_ flowController: PaymentSheetFlowControlling, load: Load, sheetId: String? = nil) -> [RCTPromiseResolveBlock] {
        lock.lock()
        defer { lock.unlock() }
        guard currentLoad === load else { return [] }
        _flowController = flowController
        _sheet = nil
        _sheetId = sheetId
        return takeWaiting()
    }

    /// Call with the lock held.
    private func takeWaiting() -> [RCTPromiseResolveBlock] {
        currentLoad = nil
        defer { _waiting = [] }
        return _waiting.map(\.resolve)
    }

    func clearSheet(ifCurrent sheet: PaymentSheet) {
        lock.lock()
        defer { lock.unlock() }
        if _sheet === sheet {
            _sheet = nil
            _sheetId = nil
        }
    }

    func clearFlowController(ifCurrent flowController: PaymentSheetFlowControlling) {
        lock.lock()
        defer { lock.unlock() }
        if _flowController === flowController {
            _flowController = nil
            _sheetId = nil
        }
    }
}

/// Settles a React Native promise once, including a timeout racing the result.
final class PromiseSettler {
    private var resolve: RCTPromiseResolveBlock?
    private let lock = NSLock()

    init(_ resolve: @escaping RCTPromiseResolveBlock) {
        self.resolve = resolve
    }

    @discardableResult
    func settle(_ value: Any?) -> Bool {
        lock.lock()
        let resolve = self.resolve
        self.resolve = nil
        lock.unlock()
        resolve?(value)
        return resolve != nil
    }
}
