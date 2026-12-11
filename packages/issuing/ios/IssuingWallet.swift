import Foundation
import PassKit

public enum IssuingWallet {
    public static func passButtonStyle(iosTheme: String?) -> PKAddPassButtonStyle {
        if iosTheme == "dark" {
            return .blackOutline
        }
        return .black
    }

    public static func canAdd(
        onCurrentDevice: Bool,
        onPairedDevice: Bool,
        hasPairedAppleWatch: Bool
    ) -> Bool {
        if !hasPairedAppleWatch {
            return !onCurrentDevice
        }
        let places = (onCurrentDevice ? 1 : 0) + (onPairedDevice ? 1 : 0)
        return places < 2
    }

    public static func eligibilityStatus(
        canAddCard: Bool,
        onCurrentDevice: Bool,
        onPairedDevice: Bool
    ) -> String? {
        if !canAddCard {
            return "CARD_ALREADY_EXISTS"
        }
        if onPairedDevice {
            return "CARD_EXISTS_ON_PAIRED_DEVICE"
        }
        if onCurrentDevice {
            return "CARD_EXISTS_ON_CURRENT_DEVICE"
        }
        return nil
    }

    public static func probeStatus(
        canAddPaymentPass: Bool,
        canAddCard: Bool,
        onCurrentDevice: Bool,
        onPairedDevice: Bool
    ) -> (canAddCard: Bool, status: String?) {
        if !canAddPaymentPass {
            return (false, "UNSUPPORTED_DEVICE")
        }
        return (
            canAddCard,
            eligibilityStatus(
                canAddCard: canAddCard,
                onCurrentDevice: onCurrentDevice,
                onPairedDevice: onPairedDevice
            )
        )
    }

    public static func completionStatus(error: NSError?) -> String {
        guard let error = error else {
            return "completed"
        }
        if error.domain == PKPassKitErrorDomain && error.code == PKAddPaymentPassError.userCancelled.rawValue {
            return "canceled"
        }
        return "failed"
    }

    public static func cardholderNameError(_ name: String?) -> String? {
        if name == nil {
            return "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />"
        }
        if name?.isEmpty == true {
            return "`cardDetails.name` is required, but the passed string was empty"
        }
        return nil
    }

    public static func paymentNetwork(brand: String?) -> PKPaymentNetwork? {
        switch brand?.lowercased() {
        case "visa":
            return .visa
        case "mastercard":
            return .masterCard
        default:
            return nil
        }
    }
}

struct IssuingPassRecord {
    let primaryAccountIdentifier: String
    let passActivationState: PKSecureElementPass.PassActivationState
    let isRemotePass: Bool
}

enum IssuingPassLibrary {
    static func locate(
        primaryAccountIdentifier: String,
        hasPairedAppleWatch: Bool,
        currentPasses: () -> [IssuingPassRecord] = IssuingPassLibrary.devicePasses,
        remotePasses: () -> [IssuingPassRecord] = IssuingPassLibrary.pairedPasses,
        completion: (Bool, Bool) -> Void
    ) {
        let onCurrent = currentPasses().contains { pass in
            pass.primaryAccountIdentifier == primaryAccountIdentifier &&
                pass.passActivationState != .deactivated &&
                !pass.isRemotePass
        }
        if !hasPairedAppleWatch {
            completion(onCurrent, false)
            return
        }
        let onPaired = remotePasses().contains { pass in
            pass.primaryAccountIdentifier == primaryAccountIdentifier &&
                pass.passActivationState != .deactivated
        }
        completion(onCurrent, onPaired)
    }

    static func devicePasses() -> [IssuingPassRecord] {
        PKPassLibrary().passes(of: .secureElement).compactMap { pass in
            guard let element = pass.secureElementPass else {
                return nil
            }
            return IssuingPassRecord(
                primaryAccountIdentifier: element.primaryAccountIdentifier,
                passActivationState: element.passActivationState,
                isRemotePass: pass.isRemotePass
            )
        }
    }

    static func pairedPasses() -> [IssuingPassRecord] {
        PKPassLibrary().remoteSecureElementPasses.map { element in
            IssuingPassRecord(
                primaryAccountIdentifier: element.primaryAccountIdentifier,
                passActivationState: element.passActivationState,
                isRemotePass: element.isRemotePass
            )
        }
    }
}
