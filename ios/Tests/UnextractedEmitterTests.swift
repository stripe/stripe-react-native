import Foundation
import ObjectiveC
@testable import StripeReactNativePayments
import XCTest

/// Financial Connections events stay on the legacy module. Payment events use
/// `StripePaymentsModule`, which is a different emitter.
final class UnextractedEmitterTests: XCTestCase {
    private final class EventLog {
        struct Event {
            let name: String
            let body: NSDictionary?
        }

        private var storage: [ObjectIdentifier: [Event]] = [:]

        func record(_ object: AnyObject, name: String, body: AnyObject?) {
            storage[ObjectIdentifier(object), default: []].append(
                Event(name: name, body: body as? NSDictionary)
            )
        }

        func events(for object: AnyObject) -> [Event] {
            storage[ObjectIdentifier(object)] ?? []
        }
    }

    func test_legacyModuleIsUnextractedEmitterAndReceivesFinancialConnectionsEvents() throws {
        let savedUnextracted = StripeSdkImpl.shared.unextractedEmitter
        let savedPayments = StripeSdkImpl.shared.emitter
        defer {
            StripeSdkImpl.shared.unextractedEmitter = savedUnextracted
            StripeSdkImpl.shared.emitter = savedPayments
        }

        let log = EventLog()
        let legacy = recordingModule(
            superclassName: "StripeLegacySdkModule",
            subclassName: "UnextractedEmitterRecordingLegacy",
            log: log
        )
        let payments = recordingModule(
            superclassName: "StripePaymentsModule",
            subclassName: "UnextractedEmitterRecordingPayments",
            log: log
        )

        XCTAssertIdentical(StripeSdkImpl.shared.unextractedEmitter as AnyObject?, legacy)
        XCTAssertIdentical(StripeSdkImpl.shared.emitter as AnyObject?, payments)
        XCTAssertTrue(legacy.isKind(of: try XCTUnwrap(NSClassFromString("StripeLegacySdkModule"))))
        XCTAssertTrue(payments.isKind(of: try XCTUnwrap(NSClassFromString("StripePaymentsModule"))))

        let payload: [String: Any] = [
            "name": "open",
            "financialConnectionsSessionId": "fcsess_test",
        ]
        StripeSdkImpl.shared.unextractedEmitter?.emitOnFinancialConnectionsEvent(payload)

        let legacyEvents = log.events(for: legacy)
        XCTAssertEqual(legacyEvents.map(\.name), ["onFinancialConnectionsEvent"])
        XCTAssertEqual(legacyEvents.first?.body?["name"] as? String, "open")
        XCTAssertEqual(
            legacyEvents.first?.body?["financialConnectionsSessionId"] as? String,
            "fcsess_test"
        )
        XCTAssertTrue(log.events(for: payments).isEmpty)
    }

    private func recordingModule(
        superclassName: String,
        subclassName: String,
        log: EventLog
    ) -> NSObject {
        let subclass = recordingClass(
            superclassName: superclassName,
            subclassName: subclassName,
            log: log
        )
        return (subclass as! NSObject.Type).init()
    }

    private func recordingClass(
        superclassName: String,
        subclassName: String,
        log: EventLog
    ) -> AnyClass {
        let superclass = NSClassFromString(superclassName)!
        if let existing = NSClassFromString(subclassName) {
            return existing
        }
        let subclass = subclassName.withCString { name in
            objc_allocateClassPair(superclass, name, 0)!
        }
        let block: @convention(block) (AnyObject, NSString, AnyObject?) -> Void = { object, name, body in
            log.record(object, name: name as String, body: body)
        }
        let added = "v@:@@".withCString { types in
            class_addMethod(
                subclass,
                NSSelectorFromString("sendEventWithName:body:"),
                imp_implementationWithBlock(block),
                types
            )
        }
        XCTAssertTrue(added)
        objc_registerClassPair(subclass)
        return subclass
    }
}
