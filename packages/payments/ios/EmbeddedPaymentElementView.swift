//
//  EmbeddedPaymentElementView.swift
//  stripe-react-native
//
//  Created by Nick Porter on 4/16/25.
//

import Foundation
import React
import StripePaymentSheet
import UIKit

@objc(EmbeddedPaymentElementContainerView)
public class EmbeddedPaymentElementContainerView: UIView, UIGestureRecognizerDelegate {

    private var embeddedPaymentElementView: UIView?
    private weak var shownElement: EmbeddedPaymentElement?
    private var didShowElement = false
    @objc public var confirmSurfaceId: String?
    @objc public var paymentsTypedEvents = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
    }

    required init?(coder: NSCoder) {
        fatalError()
    }

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            if let confirmSurfaceId,
               confirmSurfaceId != StripeSdkImpl.shared.embeddedConfirmSurfaceId {
                if didShowElement || StripeSdkImpl.shared.embeddedInstance != nil {
                    reportReplacedElement()
                }
                return
            }
            guard StripeSdkImpl.shared.embeddedInstance != nil else {
                return
            }
            LiveSheet.shared.takeEmbeddedOrWait(view: self) { taken in
                guard self.window != nil else {
                    if taken {
                        LiveSheet.shared.releaseIfOwner(self)
                    }
                    return
                }
                if taken {
                    self.attachPaymentElementIfAvailable()
                } else {
                    var payload: [String: Any] = ["message": LiveSheet.message]
                    if let confirmSurfaceId = self.confirmSurfaceId {
                        payload["confirmSurfaceId"] = confirmSurfaceId
                    }
                    StripeSdkImpl.shared.emitEmbeddedLoadingFailed(payload, typedEvents: self.paymentsTypedEvents)
                }
            }
        }
    }

    public override func willMove(toWindow newWindow: UIWindow?) {
        super.willMove(toWindow: newWindow)
        if newWindow == nil {
            // Remove the embedded view when moving away from window
            removePaymentElement()
        }
    }

    private func attachPaymentElementIfAvailable() {
        // Don't attach if already attached
        guard embeddedPaymentElementView == nil,
              let embeddedElement = StripeSdkImpl.shared.embeddedInstance else {
            return
        }

        if didShowElement && shownElement !== embeddedElement {
            reportReplacedElement()
            return
        }
        if let confirmSurfaceId,
           confirmSurfaceId != StripeSdkImpl.shared.embeddedConfirmSurfaceId {
            reportReplacedElement()
            return
        }

        let paymentElementView = embeddedElement.view
        addSubview(paymentElementView)
        paymentElementView.translatesAutoresizingMaskIntoConstraints = false

        NSLayoutConstraint.activate([
            paymentElementView.topAnchor.constraint(equalTo: topAnchor),
            paymentElementView.leadingAnchor.constraint(equalTo: leadingAnchor),
            paymentElementView.trailingAnchor.constraint(equalTo: trailingAnchor),
            paymentElementView.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])

        self.embeddedPaymentElementView = paymentElementView
        self.shownElement = embeddedElement
        self.didShowElement = true

        // Update the presenting view controller whenever we attach
        updatePresentingViewController()
    }

    private func reportReplacedElement() {
        removePaymentElement()
        var payload: [String: Any] = ["message": StripeSdkImpl.embeddedReloadMessage]
        if let confirmSurfaceId {
            payload["confirmSurfaceId"] = confirmSurfaceId
        }
        StripeSdkImpl.shared.emitEmbeddedLoadingFailed(payload, typedEvents: paymentsTypedEvents)
    }

    private func removePaymentElement() {
        embeddedPaymentElementView?.removeFromSuperview()
        embeddedPaymentElementView = nil
    }

    private func updatePresentingViewController() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            StripeSdkImpl.shared.embeddedInstance?.presentingViewController = RCTPresentedViewController()
        }
    }
}
