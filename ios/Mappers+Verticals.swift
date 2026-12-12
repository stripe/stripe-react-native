import Foundation
import StripeFinancialConnections
import StripeReactNativePayments

extension Mappers {
    class func mapToFinancialConnectionsReturnURL(urlScheme: String) -> String {
        return urlScheme + "://financial_connections_redirect"
    }

    class func financialConnectionsEventToMap(_ event: FinancialConnectionsEvent) -> [String: Any] {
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

        let mappedEvent: [String: Any] = [
            "name": event.name.rawValue,
            "financialConnectionsSessionId": event.financialConnectionsSessionId,
            "metadata": metadata,
        ]

        return mappedEvent
    }

}
