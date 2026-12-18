//
//  Tests.swift
//  Tests
//
//  Created by Charles Cruzan on 6/21/22.
//  Copyright © 2022 Facebook. All rights reserved.
//

import PassKit
@testable import stripe_react_native
import XCTest

class PushProvisioningTests: XCTestCase {
    func testCanAddCardToWalletInTestMode() throws {
        PushProvisioningUtils.canAddCardToWallet(primaryAccountIdentifier: "",
                                                 testEnv: true,
                                                 hasPairedAppleWatch: false) { canAddCard, status in
            XCTAssertEqual(canAddCard, true)
            XCTAssertEqual(status, nil)
        }
    }

    func testCanAddCardToWalletInLiveMode() throws {
        PushProvisioningUtils.canAddCardToWallet(primaryAccountIdentifier: "",
                                                 testEnv: false,
                                                 hasPairedAppleWatch: false) { canAddCard, status in
            XCTAssertEqual(canAddCard, false)
            XCTAssertEqual(status, PushProvisioningUtils.AddCardToWalletStatus.UNSUPPORTED_DEVICE)
        }
    }

    func testCanAddPaymentPassInTestMode() throws {
        XCTAssertEqual(
            PushProvisioningUtils.canAddPaymentPass(isTestMode: true),
            true
        )
    }

    func testCanAddPaymentPassInLiveMode() throws {
        XCTAssertEqual(
            PushProvisioningUtils.canAddPaymentPass(isTestMode: false),
            false
        )
    }

    func testBuildRequestConfiguration_missingName() {
        let view = AddToWalletButtonView(frame: .zero)
        view.cardDetails = [:]
        let built = view.buildRequestConfiguration()
        XCTAssertNil(built.configuration)
        let error = built.error?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />"
        )
    }

    func testBuildRequestConfiguration_emptyName() {
        let view = AddToWalletButtonView(frame: .zero)
        view.cardDetails = ["name": ""]
        let built = view.buildRequestConfiguration()
        XCTAssertNil(built.configuration)
        let error = built.error?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "`cardDetails.name` is required, but the passed string was empty"
        )
    }

    func testBuildRequestConfiguration_minimalValidConfiguration() {
        let view = AddToWalletButtonView(frame: .zero)
        view.cardDetails = ["name": "Jane Doe", "description": "Card", "lastFour": "4242", "brand": "Visa"]
        let built = view.buildRequestConfiguration()
        XCTAssertNil(built.error)
        XCTAssertEqual(built.configuration?.cardholderName, "Jane Doe")
        XCTAssertEqual(built.configuration?.localizedDescription, "Card")
        XCTAssertEqual(built.configuration?.primaryAccountSuffix, "4242")
    }

    func testCheckIfPassExists() throws {
        XCTAssertEqual(
            PushProvisioningUtils.getPassLocation(last4: "4242"),
            nil
        )
    }
}
