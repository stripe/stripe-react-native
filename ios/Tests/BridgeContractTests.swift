import StripeFinancialConnections
import StripeReactNativeCore
@testable import StripeReactNativeFinancialConnections
@testable import StripeReactNativePayments
import XCTest

/// Runs every iOS fixture in packages/bridge-contracts/fixtures through the
/// production mapper for its method and checks the shared and ios assertions.
/// Methods that moved to StripeFinancialConnectionsClient are skipped here and
/// run by FinancialConnectionsBridgeContractTests. Fixture files stay put.
/// See CONTRIBUTING.md, "Bridge contract fixtures".
@MainActor
final class BridgeContractTests: XCTestCase {
    /// Owned by StripeFinancialConnectionsClient. The scan no longer requires a payments runner.
    private let financialConnectionsMethods: Set<String> = [
        "StripeFinancialConnections.collectBankAccount",
        "StripeFinancialConnections.collectBankAccountToken",
        "StripeFinancialConnections.collectFinancialConnectionsAccounts",
        "StripeFinancialConnections.verifyMicrodeposits",
    ]

    func test_fixturesMatchTheIOSMappers() throws {
        let fixtures = try BridgeFixture.all()
        XCTAssertFalse(fixtures.isEmpty, "No bridge contract fixtures found in \(BridgeFixture.directory.path)")
        var checked = 0
        for fixture in fixtures where fixture.platforms.contains("ios") {
            if financialConnectionsMethods.contains(fixture.method) { continue }
            guard let runner = BridgeRunners.forMethod[fixture.method] else {
                XCTFail("No iOS runner for \(fixture.method) (\(fixture.name))")
                continue
            }
            do {
                let failures = BridgeAssert.failures(fixture, try runner(fixture))
                if !failures.isEmpty {
                    XCTFail("\(fixture.name):\n  " + failures.joined(separator: "\n  "))
                }
            } catch {
                XCTFail("\(fixture.name): runner threw \(error)")
            }
            checked += 1
        }
        print("Bridge contract fixtures checked on iOS: \(checked)")
    }
}

/// Runs the bridge fixtures for the methods that moved off StripeSdkImpl.
/// Fixture method strings are StripeFinancialConnections.* so they match the JSON. A parsed
/// consent is the observation, because presenting the sheet needs the network.
/// Invalid consent calls StripeFinancialConnectionsClient, which resolves the
/// same error before presenting.
@MainActor
final class FinancialConnectionsBridgeContractTests: XCTestCase {
    private static let ownedMethods: Set<String> = [
        "StripeFinancialConnections.collectBankAccount",
        "StripeFinancialConnections.collectBankAccountToken",
        "StripeFinancialConnections.collectFinancialConnectionsAccounts",
        "StripeFinancialConnections.verifyMicrodeposits",
    ]

    func test_fixturesMatchTheFinancialConnectionsClient() throws {
        let fixtures = try BridgeFixture.all()
        var checked = 0
        for fixture in fixtures where fixture.platforms.contains("ios") && Self.ownedMethods.contains(fixture.method) {
            guard let runner = Self.runners[fixture.method] else {
                XCTFail("No financial-connections runner for \(fixture.method) (\(fixture.name))")
                continue
            }
            do {
                let failures = BridgeAssert.failures(fixture, try runner(fixture))
                if !failures.isEmpty {
                    XCTFail("\(fixture.name):\n  " + failures.joined(separator: "\n  "))
                }
            } catch {
                XCTFail("\(fixture.name): runner threw \(error)")
            }
            checked += 1
        }
        if BridgeFixture.allowedFamilies() == nil {
            let methods = Set(fixtures.filter { Self.ownedMethods.contains($0.method) }.map(\.method))
            XCTAssertEqual(methods, Self.ownedMethods)
            XCTAssertGreaterThan(checked, 0)
        }
        print("Financial connections bridge fixtures checked on iOS: \(checked)")
    }

    private static let runners: [String: BridgeRunners.Runner] = [
        "StripeFinancialConnections.verifyMicrodeposits": { fixture in
            let params = try BridgeRunners.require(fixture.dictionary("params"), "params")
            let clientSecret = try BridgeRunners.require(fixture.string("clientSecret"), "clientSecret")
            return try BridgeRunners.withInstalledStripeClient(fixture) {
                let resolution = BridgeRunners.Resolution()
                StripeFinancialConnectionsClient.shared.verifyMicrodeposits(
                    fixture.bool("isPaymentIntent"),
                    clientSecret: clientSecret,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
                return BridgeObservation(roots: ["result": resolution.result])
            }
        },
        "StripeFinancialConnections.collectBankAccount": { fixture in
            let params = try BridgeRunners.require(fixture.dictionary("params"), "params")
            let clientSecret = try BridgeRunners.require(fixture.string("clientSecret"), "clientSecret")
            let savedProcess = StripeClientHolder.process
            StripeClientHolder.installProcess(.init(
                publishableKey: "pk_test_bridge_process",
                stripeAccountId: "acct_bridge_process"
            ))
            defer { StripeClientHolder.installProcess(savedProcess) }
            let resolution = BridgeRunners.Resolution()
            StripeFinancialConnectionsClient.shared.collectBankAccount(
                fixture.bool("isPaymentIntent"),
                clientSecret: clientSecret,
                params: params,
                client: fixture.dictionary("client"),
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return BridgeObservation(roots: ["result": resolution.result])
        },
        "StripeFinancialConnections.collectBankAccountToken": { fixture in
            try financialConnections(fixture) { client, clientSecret, params, resolution in
                client.collectToken(
                    clientSecret,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripeFinancialConnections.collectFinancialConnectionsAccounts": { fixture in
            try financialConnections(fixture) { client, clientSecret, params, resolution in
                client.collectAccounts(
                    clientSecret,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
    ]

    /// Maps the options, and calls the client only when the consent is invalid, which it reports before presenting.
    private static func financialConnections(
        _ fixture: BridgeFixture,
        call: (StripeFinancialConnectionsClient, String, NSDictionary, BridgeRunners.Resolution) -> Void
    ) throws -> BridgeObservation {
        let clientSecret = try BridgeRunners.require(fixture.string("clientSecret"), "clientSecret")
        let params = try BridgeRunners.require(fixture.dictionary("params"), "params")
        do {
            return BridgeObservation(roots: [
                "preCollectedConsent": try readConsent(params),
                "configuration": sheetConfiguration(params),
            ])
        } catch {
            return try BridgeRunners.withPublishableKey {
                let resolution = BridgeRunners.Resolution()
                call(StripeFinancialConnectionsClient.shared, clientSecret, params, resolution)
                return BridgeObservation(roots: ["result": resolution.result])
            }
        }
    }
}
