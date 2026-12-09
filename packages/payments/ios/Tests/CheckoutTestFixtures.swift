import Foundation
@_spi(ReactNativeSDK) import StripeCore
@testable @_spi(ReactNativeSDK) import StripePaymentSheet

/// Uses the native decoder so bridge tests exercise real Checkout session models.
enum CheckoutTestFixtures {
    static func session(
        status: String = "open",
        paymentStatus: String = "unpaid",
        configuration: CheckoutElementsController.Configuration? = nil,
        paymentMethods: [String] = ["card"]
    ) throws -> CheckoutElementsController.Session {
        let data = try JSONSerialization.data(withJSONObject: response(
            status: status,
            paymentStatus: paymentStatus,
            paymentMethods: paymentMethods
        ))
        let response = try StripeJSONDecoder().decode(CheckoutClientAPIResponse.self, from: data)
        return CheckoutElementsController.Session(
            apiResponse: response,
            clientSecret: "cs_test_secret",
            localState: .empty,
            configuration: configuration
        )
    }

    static func response(
        status: String = "open",
        paymentStatus: String = "unpaid",
        paymentMethods: [String] = ["card"],
        allowedShippingCountries: [String]? = nil,
        includeAdaptivePricing: Bool = false
    ) -> [String: Any] {
        var payload: [String: Any] = [
            "id": "cs_test",
            "ui_mode": "mobile_elements",
            "livemode": false,
            "status": status,
            "payment_status": paymentStatus,
            "confirmation_status": "succeeded",
            "presentment_currency": "usd",
            "integration_currency": "usd",
            "items": [[
                "key": "group_1",
                "type": "one_time_price",
                "one_time_price": [
                    "items": [[
                        "inner_item_key": "item_1",
                        "quantity": 2,
                        "unit_amount": 1050,
                        "unit_amount_decimal": "1050.25",
                        "amount_details": [
                            "subtotal": 2100,
                            "total": 2250,
                            "tax_amounts": [],
                            "tax_inclusive": 0,
                            "tax_exclusive": 150,
                        ],
                        "adjustable_quantity": ["enabled": true, "minimum": 1, "maximum": 5],
                        "price": [
                            "id": "price_1",
                            "currency": "usd",
                            "unit_amount": 1050,
                            "product": ["name": "Test item", "images": ["https://example.com/item.png"]],
                        ],
                    ], ],
                    "subtotal": 2100,
                    "total": 2250,
                ],
            ], ],
            "total_summary": [
                "subtotal": 2100,
                "total": 2250,
                "tax_exclusive": 150,
                "tax_inclusive": 0,
                "total_tax_amounts": [],
            ],
            "merchant_info": ["country": "US"],
            "elements_session_id": "es_test",
            "ordered_payment_method_types_and_wallets": paymentMethods,
        ]
        if let allowedShippingCountries {
            payload["shipping_address_collection"] = ["allowed_countries": allowedShippingCountries]
        }
        if includeAdaptivePricing {
            payload["adaptive_pricing_info"] = [
                "integration_currency_option": [
                    "currency": "usd",
                    "amount": 2250,
                    "disclosure": [
                        "caption": "1 USD = 1 USD",
                        "details": "Integration currency",
                    ],
                ],
                "local_currency_options": [[
                    "currency": "gbp",
                    "amount": 1800,
                    "disclosure": [
                        "caption": "1 GBP = 1.25 USD",
                        "details": "Includes a conversion fee.",
                    ],
                ]],
            ]
        }
        return payload
    }
}
