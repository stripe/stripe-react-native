import StripeFinancialConnections
import StripeReactNativeCore
@testable import StripeReactNativeFinancialConnections
import XCTest

/// Runs the bridge fixtures for the StripeFinancialConnections methods. The
/// fixtures stay in packages/bridge-contracts. BridgeFixture, BridgeRunners,
/// and BridgeAssert come from ios/Tests and packages/payments/ios/Tests, which
/// the Podfile compiles into the same ReactTestAppTests target.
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
