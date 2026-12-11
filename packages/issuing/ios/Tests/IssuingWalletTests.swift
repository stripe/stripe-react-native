import XCTest
import PassKit
@testable import StripeReactNativeIssuing

final class IssuingWalletTests: XCTestCase {
    func testDarkThemeMapsToTheOnDarkPassButton() {
        XCTAssertEqual(IssuingWallet.passButtonStyle(iosTheme: "dark"), .blackOutline)
    }

    func testLightAndUnknownThemesMapToTheOnLightPassButton() {
        XCTAssertEqual(IssuingWallet.passButtonStyle(iosTheme: "light"), .black)
        XCTAssertEqual(IssuingWallet.passButtonStyle(iosTheme: nil), .black)
        XCTAssertEqual(IssuingWallet.passButtonStyle(iosTheme: "condensed"), .black)
    }

    func testCanAddRequiresBothDevicesWhenAWatchIsPaired() {
        XCTAssertFalse(IssuingWallet.canAdd(onCurrentDevice: true, onPairedDevice: false, hasPairedAppleWatch: false))
        XCTAssertTrue(IssuingWallet.canAdd(onCurrentDevice: false, onPairedDevice: true, hasPairedAppleWatch: false))
        XCTAssertTrue(IssuingWallet.canAdd(onCurrentDevice: true, onPairedDevice: false, hasPairedAppleWatch: true))
        XCTAssertTrue(IssuingWallet.canAdd(onCurrentDevice: false, onPairedDevice: true, hasPairedAppleWatch: true))
        XCTAssertFalse(IssuingWallet.canAdd(onCurrentDevice: true, onPairedDevice: true, hasPairedAppleWatch: true))
        XCTAssertTrue(IssuingWallet.canAdd(onCurrentDevice: false, onPairedDevice: false, hasPairedAppleWatch: true))
    }

    func testEligibilityStatusNamesTheDeviceThatAlreadyHasTheCard() {
        XCTAssertEqual(
            IssuingWallet.eligibilityStatus(canAddCard: false, onCurrentDevice: true, onPairedDevice: true),
            "CARD_ALREADY_EXISTS"
        )
        XCTAssertEqual(
            IssuingWallet.eligibilityStatus(canAddCard: true, onCurrentDevice: false, onPairedDevice: true),
            "CARD_EXISTS_ON_PAIRED_DEVICE"
        )
        XCTAssertEqual(
            IssuingWallet.eligibilityStatus(canAddCard: true, onCurrentDevice: true, onPairedDevice: false),
            "CARD_EXISTS_ON_CURRENT_DEVICE"
        )
        XCTAssertNil(IssuingWallet.eligibilityStatus(canAddCard: true, onCurrentDevice: false, onPairedDevice: false))
    }

    func testProbeStatusReportsAnUnsupportedDeviceBeforePassLocations() {
        let unsupported = IssuingWallet.probeStatus(
            canAddPaymentPass: false,
            canAddCard: true,
            onCurrentDevice: false,
            onPairedDevice: false
        )
        XCTAssertFalse(unsupported.canAddCard)
        XCTAssertEqual(unsupported.status, "UNSUPPORTED_DEVICE")

        let ready = IssuingWallet.probeStatus(
            canAddPaymentPass: true,
            canAddCard: true,
            onCurrentDevice: false,
            onPairedDevice: false
        )
        XCTAssertTrue(ready.canAddCard)
        XCTAssertNil(ready.status)
    }

    func testCompletionStatusDistinguishesCancelFromFailure() {
        XCTAssertEqual(IssuingWallet.completionStatus(error: nil), "completed")
        let canceled = NSError(
            domain: PKPassKitErrorDomain,
            code: PKAddPaymentPassError.userCancelled.rawValue
        )
        XCTAssertEqual(IssuingWallet.completionStatus(error: canceled), "canceled")
        let failed = NSError(domain: PKPassKitErrorDomain, code: PKAddPaymentPassError.unsupported.rawValue)
        XCTAssertEqual(IssuingWallet.completionStatus(error: failed), "failed")
    }

    func testCardholderNameErrorRejectsAMissingOrEmptyName() {
        XCTAssertEqual(
            IssuingWallet.cardholderNameError(nil),
            "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />"
        )
        XCTAssertEqual(
            IssuingWallet.cardholderNameError(""),
            "`cardDetails.name` is required, but the passed string was empty"
        )
        XCTAssertNil(IssuingWallet.cardholderNameError("Ada Lovelace"))
    }

    func testPaymentNetworkMapsVisaAndMastercardOnly() {
        XCTAssertEqual(IssuingWallet.paymentNetwork(brand: "Visa"), .visa)
        XCTAssertEqual(IssuingWallet.paymentNetwork(brand: "mastercard"), .masterCard)
        XCTAssertNil(IssuingWallet.paymentNetwork(brand: "amex"))
        XCTAssertNil(IssuingWallet.paymentNetwork(brand: nil))
    }

    func testLocateMatchesActivePassesAndSkipsTheWatchWhenItIsUnpaired() {
        var remoteReads = 0
        var onCurrent = true
        var onPaired = true
        IssuingPassLibrary.locate(
            primaryAccountIdentifier: "V-123",
            hasPairedAppleWatch: false,
            currentPasses: {
                [
                    makeIssuingPass("V-123", remote: true),
                    makeIssuingPass("other"),
                    makeIssuingPass("V-123", state: .deactivated),
                    makeIssuingPass("V-123"),
                ]
            },
            remotePasses: {
                remoteReads += 1
                return [makeIssuingPass("V-123")]
            }
        ) { current, paired in
            onCurrent = current
            onPaired = paired
        }
        XCTAssertEqual(remoteReads, 0)
        XCTAssertTrue(onCurrent)
        XCTAssertFalse(onPaired)

        IssuingPassLibrary.locate(
            primaryAccountIdentifier: "V-123",
            hasPairedAppleWatch: false,
            currentPasses: { [makeIssuingPass("V-999"), makeIssuingPass("V-123", state: .deactivated)] },
            remotePasses: { [makeIssuingPass("V-123")] }
        ) { current, paired in
            onCurrent = current
            onPaired = paired
        }
        XCTAssertFalse(onCurrent)
        XCTAssertFalse(onPaired)
    }

    func testLocateReadsThePairedWatchWhenOneIsPaired() {
        var onCurrent = false
        var onPaired = false
        IssuingPassLibrary.locate(
            primaryAccountIdentifier: "V-123",
            hasPairedAppleWatch: true,
            currentPasses: { [makeIssuingPass("V-123")] },
            remotePasses: { [makeIssuingPass("V-123", state: .deactivated), makeIssuingPass("other")] }
        ) { current, paired in
            onCurrent = current
            onPaired = paired
        }
        XCTAssertTrue(onCurrent)
        XCTAssertFalse(onPaired)

        IssuingPassLibrary.locate(
            primaryAccountIdentifier: "V-123",
            hasPairedAppleWatch: true,
            currentPasses: { [] },
            remotePasses: { [makeIssuingPass("V-123")] }
        ) { current, paired in
            onCurrent = current
            onPaired = paired
        }
        XCTAssertFalse(onCurrent)
        XCTAssertTrue(onPaired)
    }
}

private func makeIssuingPass(
    _ identifier: String,
    state: PKSecureElementPass.PassActivationState = .activated,
    remote: Bool = false
) -> IssuingPassRecord {
    IssuingPassRecord(
        primaryAccountIdentifier: identifier,
        passActivationState: state,
        isRemotePass: remote
    )
}
