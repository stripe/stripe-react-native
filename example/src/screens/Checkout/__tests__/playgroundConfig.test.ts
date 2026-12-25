import { API_URL } from '../../../Config';
import {
  backendURLForOption,
  buildSessionParameters,
  checkoutConfiguration,
  defaultPlaygroundSettings,
  resolvedEmail,
  validateSettings,
} from '../playgroundConfig';

describe('Checkout playground configuration', () => {
  it('uses the current hosted backend unless the saved URL is manual', () => {
    const savedURL = 'https://previous.example.com';
    expect(backendURLForOption('hosted', savedURL)).toBe(
      `${API_URL}/playground`
    );
    expect(backendURLForOption(undefined, savedURL)).toBe(
      `${API_URL}/playground`
    );
    expect(backendURLForOption('manual', savedURL)).toBe(savedURL);
  });

  it('builds the standard stripe-ios cart request', () => {
    expect(buildSessionParameters(defaultPlaygroundSettings)).toMatchObject({
      currency: 'usd',
      customer_email: 'jenny@example.com',
      customer_creation: 'always',
      automatic_tax: { enabled: true },
      invoice_creation: { enabled: true },
      allowed_payment_method_types: ['card'],
      shipping_address_collection: {
        allowed_countries: ['US', 'CA', 'IE', 'GB'],
      },
      items: [
        {
          type: 'one_time_price',
          one_time_price: {
            items: [
              expect.objectContaining({ quantity: 2 }),
              expect.objectContaining({ quantity: 1 }),
            ],
          },
        },
      ],
    });
    expect(
      buildSessionParameters(defaultPlaygroundSettings)
    ).not.toHaveProperty('payment_method_types');
    expect(buildSessionParameters(defaultPlaygroundSettings)).toMatchObject({
      ui_mode: 'mobile_elements',
      allowed_payment_method_types: ['card'],
    });
  });

  it('omits the payment method allowlist for automatic payment methods', () => {
    expect(
      buildSessionParameters({
        ...defaultPlaygroundSettings,
        automaticPaymentMethods: true,
      })
    ).not.toHaveProperty('allowed_payment_method_types');
  });

  it('builds the zero-amount cart scenario', () => {
    const request = buildSessionParameters({
      ...defaultPlaygroundSettings,
      cartScenario: 'zeroAmount',
    }) as { items: Array<{ one_time_price: { items: unknown[] } }> };

    expect(request.items[0]?.one_time_price.items).toEqual([
      expect.objectContaining({
        quantity: 1,
        price_data: expect.objectContaining({ unit_amount: 0 }),
      }),
    ]);
  });

  it('uses the Adaptive Pricing test email convention', () => {
    const settings = {
      ...defaultPlaygroundSettings,
      adaptivePricingCountry: 'FR' as const,
    };

    expect(resolvedEmail(settings)).toBe('test+location_FR@example.com');
    expect(buildSessionParameters(settings)).toMatchObject({
      adaptive_pricing: { enabled: true },
      customer_email: 'test+location_FR@example.com',
    });
    expect(
      checkoutConfiguration({
        clientSecret: 'cs_test_secret',
        settings,
      })
    ).toMatchObject({ currencySelectorElement: {} });
  });

  it('rejects incompatible server email and customer settings', () => {
    expect(
      validateSettings({
        ...defaultPlaygroundSettings,
        customerType: 'new',
      })
    ).toContain('requires Guest');
  });

  it.each([
    ['automatic', undefined],
    ['required', 'required'],
  ] as const)(
    'configures %s billing address collection on the session',
    (billingAddressCollection, expected) => {
      const settings = {
        ...defaultPlaygroundSettings,
        billingAddressCollection,
      };

      expect(buildSessionParameters(settings).billing_address_collection).toBe(
        expected
      );
      expect(
        checkoutConfiguration({ clientSecret: 'cs_test_secret', settings })
          .paymentElement
      ).not.toHaveProperty('billingDetailsCollectionConfiguration');
    }
  );

  it('maps local defaults into Checkout configuration', () => {
    const configuration = checkoutConfiguration({
      clientSecret: 'cs_test_secret',
      settings: {
        ...defaultPlaygroundSettings,
        emailSource: 'local',
        defaultShippingAddressOption: 'usTestAddress',
      },
    });

    expect(configuration).toMatchObject({
      clientSecret: 'cs_test_secret',
      defaults: {
        email: 'jenny@example.com',
        shippingDetails: {
          name: 'Jenny Rosen',
          address: { country: 'US', postalCode: '94103' },
        },
      },
      paymentElement: { link: { display: 'automatic' } },
    });
  });
});

it('opts into Express Checkout with its result callback and Link display', () => {
  const onResult = jest.fn();
  const params = {
    clientSecret: 'cs_test_secret',
    settings: {
      ...defaultPlaygroundSettings,
      expressCheckoutEnabled: true,
      linkMode: 'never' as const,
    },
  };
  expect(
    checkoutConfiguration(params, onResult).expressCheckoutElement
  ).toEqual({
    link: { display: 'never' },
    appearance: { buttonLayout: {} },
    onResult,
  });
  expect(
    checkoutConfiguration(
      { ...params, settings: defaultPlaygroundSettings },
      onResult
    ).expressCheckoutElement
  ).toBeUndefined();
  expect(checkoutConfiguration(params).expressCheckoutElement).toBeUndefined();
});

it('maps playground appearance controls and preserves native defaults', () => {
  const onResult = jest.fn();
  const settings = {
    ...defaultPlaygroundSettings,
    expressCheckoutEnabled: true,
  };
  expect(
    checkoutConfiguration(
      { clientSecret: 'cs_test_secret', settings },
      onResult
    ).expressCheckoutElement?.appearance
  ).toEqual({ buttonLayout: {} });
  expect(
    checkoutConfiguration(
      {
        clientSecret: 'cs_test_secret',
        settings: {
          ...settings,
          expressButtonTheme: 'light',
          expressBorderRadius: '0',
          expressMaxRows: '2',
          expressMaxColumns: '1',
        },
      },
      onResult
    ).expressCheckoutElement?.appearance
  ).toEqual({
    buttonTheme: 'light',
    borderRadius: 0,
    buttonLayout: { maxRows: 2, maxColumns: 1 },
  });
});
