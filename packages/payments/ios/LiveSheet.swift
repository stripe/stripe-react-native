import UIKit

final class LiveSheet {
    static let shared = LiveSheet()
    static let message =
        "Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first."
    static let embeddedLeaveWait: TimeInterval = 1

    private weak var owner: AnyObject?
    private var embedded = false
    private weak var presenter: UIViewController?
    private weak var view: UIView?

    func tryTakeSheet(owner newOwner: AnyObject, presenter: UIViewController) -> Bool {
        if isOnScreen() { return false }
        owner = newOwner
        embedded = false
        self.presenter = presenter
        view = nil
        return true
    }

    func tryTakeEmbedded(view newView: UIView) -> Bool {
        if isOnScreen() && owner !== newView { return false }
        owner = newView
        embedded = true
        presenter = nil
        view = newView
        return true
    }

    func takeSheetOrWait(owner newOwner: AnyObject, presenter: UIViewController, completion: @escaping (Bool) -> Void) {
        if tryTakeSheet(owner: newOwner, presenter: presenter) { completion(true); return }
        if !isHeldByEmbedded() { completion(false); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.embeddedLeaveWait) {
            completion(self.tryTakeSheet(owner: newOwner, presenter: presenter))
        }
    }

    func takeEmbeddedOrWait(view newView: UIView, completion: @escaping (Bool) -> Void) {
        if tryTakeEmbedded(view: newView) { completion(true); return }
        if !isHeldByEmbedded() { completion(false); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.embeddedLeaveWait) {
            completion(self.tryTakeEmbedded(view: newView))
        }
    }

    func isHeldByEmbedded() -> Bool { embedded && isOnScreen() }

    func isOnScreen() -> Bool {
        guard owner != nil else { return false }
        let onScreen =
            embedded
            ? view?.window != nil
            : presenter?.presentedViewController.map { !$0.isBeingDismissed } ?? false
        if !onScreen { reset() }
        return onScreen
    }

    func releaseIfOwner(_ releasingOwner: AnyObject) {
        if owner === releasingOwner {
            reset()
        }
    }

    func reset() {
        owner = nil
        embedded = false
        presenter = nil
        view = nil
    }
}
