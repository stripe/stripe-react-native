import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  createLinkController,
  type LinkAppearance,
  type LinkControllerConfiguration,
} from '../link';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initLinkController: jest.fn(),
  presentLinkController: jest.fn(),
  confirmLinkControllerSetupIntent: jest.fn(),
};

const appearance: LinkAppearance = {
  style: 'ALWAYS_DARK',
  lightColors: {
    primary: '#112233',
    contentOnPrimary: '#ffffff',
    borderSelected: '#445566',
  },
};

const configured: LinkControllerConfiguration = {
  merchantDisplayName: 'Example Ltd.',
  email: 'jenny@example.com',
  phoneNumber: '+15555550100',
  supportedPaymentMethodTypes: ['card', 'bankAccount'],
  paymentMethodTypes: ['card'],
  allowLogout: false,
  billingDetailsCollectionConfiguration: {
    name: 'always',
    email: 'never',
    phone: 'automatic',
    address: 'full',
    attachDefaultsToPaymentMethod: true,
  },
  appearance,
};

const paymentMethod = {
  id: 'pm_123',
  liveMode: false,
  customerId: 'cus_123',
  billingDetails: {},
  paymentMethodType: 'Card',
  AuBecsDebit: {},
  BacsDebit: {},
  Card: { brand: 'Visa', last4: '4242' },
  Fpx: {},
  Ideal: {},
  SepaDebit: {},
  USBankAccount: {},
};

const preview = {
  icon: 'data:image/png;base64,abc',
  label: 'Link',
  sublabel: 'Visa Credit •••• 4242',
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_link_controller' });
}

beforeEach(() => {
  install.mockReset();
  install.mockResolvedValue(undefined);
  native.initLinkController.mockReset();
  native.presentLinkController.mockReset();
  native.confirmLinkControllerSetupIntent.mockReset();
  native.initLinkController.mockResolvedValue({});
  native.presentLinkController.mockResolvedValue({
    paymentMethod,
    paymentMethodPreview: preview,
  });
  native.confirmLinkControllerSetupIntent.mockResolvedValue({});
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(async () => {
  jest.restoreAllMocks();
});

describe('createLinkController', () => {
  it('forwards the configuration with trailing client args', async () => {
    const stripe = client();
    const link = await createLinkController(stripe, configured);
    expect(install).not.toHaveBeenCalled();
    expect(native.initLinkController).toHaveBeenCalledWith(
      configured,
      resolveClientArgs(stripe)
    );
    await expect(link.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
      paymentMethodPreview: preview,
    });
    expect(native.presentLinkController).toHaveBeenCalledWith();
  });

  it('surfaces a client mismatch from Android init', async () => {
    native.initLinkController.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message:
          'Link Controller on Android can only use the installed Stripe client.',
      },
    });
    await expect(
      createLinkController(client(), configured)
    ).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message:
        'Link Controller on Android can only use the installed Stripe client.',
    });
    expect(install).not.toHaveBeenCalled();
  });

  it('rejects a missing merchant display name before native init', async () => {
    const stripe = client();
    const missing = createLinkController(stripe, {
      merchantDisplayName: undefined as unknown as string,
    });
    await expect(missing).rejects.toBeInstanceOf(FailedError);
    await expect(missing).rejects.toMatchObject({
      code: 'Failed',
      message: 'merchantDisplayName is required.',
    });

    const empty = createLinkController(stripe, { merchantDisplayName: '' });
    await expect(empty).rejects.toMatchObject({
      code: 'Failed',
      message: 'merchantDisplayName is required.',
    });
    expect(native.initLinkController).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('keeps the current controller when the next name is missing', async () => {
    const link = await createLinkController(client(), configured);
    native.initLinkController.mockClear();
    await expect(
      createLinkController(client(), { merchantDisplayName: '' })
    ).rejects.toMatchObject({
      message: 'merchantDisplayName is required.',
    });
    native.presentLinkController.mockResolvedValueOnce({ paymentMethod });
    await expect(link.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
    });
    expect(native.presentLinkController).toHaveBeenCalledTimes(1);
  });

  it('throws the native init error', async () => {
    native.initLinkController.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Link configuration failed.' },
    });
    await expect(
      createLinkController(client(), configured)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link configuration failed.',
    });

    native.initLinkController.mockResolvedValueOnce(null);
    await expect(
      createLinkController(client(), configured)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });

    native.initLinkController.mockRejectedValueOnce(
      new Error('Link controller failed to initialize')
    );
    await expect(
      createLinkController(client(), { merchantDisplayName: 'Example Ltd.' })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link controller failed to initialize',
    });
    expect(native.presentLinkController).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('resolves canceled and failed present results', async () => {
    const link = await createLinkController(client(), configured);
    native.presentLinkController.mockResolvedValueOnce({
      error: {
        code: 'Canceled',
        message: 'The customer canceled the Link flow.',
      },
    });
    await expect(link.present()).resolves.toEqual({ status: 'canceled' });

    native.presentLinkController.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Link is unavailable.' },
    });
    await expect(link.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'Link is unavailable.',
      }),
    });

    native.presentLinkController.mockResolvedValueOnce({});
    await expect(link.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Unknown',
        message: 'The operation failed for an unknown reason',
      }),
    });

    native.presentLinkController.mockRejectedValueOnce(
      new Error('present failed')
    );
    await expect(link.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'present failed',
      }),
    });
  });

  it('resolves confirm results from the last present', async () => {
    const link = await createLinkController(client(), configured);
    await link.present();
    await expect(link.confirmSetupIntent('seti_secret')).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmLinkControllerSetupIntent).toHaveBeenCalledWith({
      clientSecret: 'seti_secret',
    });

    native.confirmLinkControllerSetupIntent.mockResolvedValueOnce({
      error: {
        code: 'Canceled',
        message: 'The customer canceled SetupIntent confirmation.',
      },
    });
    await expect(link.confirmSetupIntent('seti_cancel')).resolves.toEqual({
      status: 'canceled',
    });

    native.confirmLinkControllerSetupIntent.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'SetupIntent confirmation failed.' },
    });
    await expect(link.confirmSetupIntent('seti_fail')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'SetupIntent confirmation failed.',
      }),
    });

    native.confirmLinkControllerSetupIntent.mockResolvedValueOnce(null);
    await expect(link.confirmSetupIntent('seti_empty')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'The operation failed',
      }),
    });

    native.confirmLinkControllerSetupIntent.mockRejectedValueOnce('nope');
    await expect(link.confirmSetupIntent('seti_throw')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'nope',
      }),
    });
  });

  it('destroys the previous controller when a second one is created', async () => {
    const first = await createLinkController(client(), configured);
    const next = {
      ...configured,
      merchantDisplayName: 'Next Ltd.',
    };
    const second = await createLinkController(client(), next);
    expect(native.initLinkController).toHaveBeenNthCalledWith(
      1,
      configured,
      resolveClientArgs(client())
    );
    expect(native.initLinkController).toHaveBeenNthCalledWith(
      2,
      next,
      resolveClientArgs(client())
    );

    await expect(first.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'This Link controller was destroyed.',
      }),
    });
    await expect(first.confirmSetupIntent('seti_old')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'This Link controller was destroyed.',
      }),
    });
    expect(native.presentLinkController).not.toHaveBeenCalled();
    expect(native.confirmLinkControllerSetupIntent).not.toHaveBeenCalled();

    native.presentLinkController.mockResolvedValueOnce({
      paymentMethod,
      paymentMethodPreview: 'not-a-preview',
    });
    await expect(second.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
    });
    expect(native.presentLinkController).toHaveBeenCalledTimes(1);
  });

  it('does not adopt an init that finishes after a newer one starts', async () => {
    let finishFirst: (value: unknown) => void = () => undefined;
    native.initLinkController.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        })
    );
    const first = createLinkController(client(), configured);
    const second = await createLinkController(client(), {
      ...configured,
      merchantDisplayName: 'Next Ltd.',
    });
    finishFirst({});
    await expect(first).rejects.toMatchObject({
      code: 'Failed',
      message:
        'This Link controller was replaced before initialization finished.',
    });
    await expect(second.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
      paymentMethodPreview: preview,
    });
    expect(native.presentLinkController).toHaveBeenCalledTimes(1);
  });

  it('reports a replaced init when the older init fails', async () => {
    let failFirst: (error: unknown) => void = () => undefined;
    native.initLinkController.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirst = reject;
        })
    );
    const first = createLinkController(client(), configured);
    const second = await createLinkController(client(), {
      ...configured,
      merchantDisplayName: 'Next Ltd.',
    });
    failFirst(new Error('late failure'));
    await expect(first).rejects.toMatchObject({
      code: 'Failed',
      message:
        'This Link controller was replaced before initialization finished.',
    });
    await expect(second.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
      paymentMethodPreview: preview,
    });
  });

  it('does not let a slower init replace the controller when a newer init fails', async () => {
    const current = await createLinkController(client(), configured);
    let finishOlder: (value: unknown) => void = () => undefined;
    native.initLinkController.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const older = createLinkController(client(), configured);
    native.initLinkController.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Link configuration failed.' },
    });
    await expect(
      createLinkController(client(), {
        ...configured,
        merchantDisplayName: 'Next Ltd.',
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link configuration failed.',
    });
    finishOlder({});
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      message:
        'This Link controller was replaced before initialization finished.',
    });
    await expect(current.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
      paymentMethodPreview: preview,
    });
    expect(native.presentLinkController).toHaveBeenCalledTimes(1);
  });

  it('keeps the previous controller when init fails or the client is null', async () => {
    const link = await createLinkController(client(), configured);
    native.initLinkController.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Link configuration failed.' },
    });
    await expect(
      createLinkController(client(), {
        ...configured,
        merchantDisplayName: 'Next Ltd.',
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link configuration failed.',
    });
    native.presentLinkController.mockClear();
    await expect(link.present()).resolves.toEqual({
      status: 'completed',
      paymentMethod,
      paymentMethodPreview: preview,
    });
    expect(native.presentLinkController).toHaveBeenCalledTimes(1);

    native.initLinkController.mockRejectedValueOnce(new Error('boom'));
    await expect(
      createLinkController(client(), { merchantDisplayName: 'Next Ltd.' })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'boom',
    });
    await expect(link.confirmSetupIntent('seti_still')).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmLinkControllerSetupIntent).toHaveBeenCalledWith({
      clientSecret: 'seti_still',
    });

    native.initLinkController.mockClear();
    await expect(
      createLinkController(null as unknown as StripeClient, configured)
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createLinkController(null as unknown as StripeClient, configured)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'createLinkController requires a StripeClient.',
    });
    expect(native.initLinkController).not.toHaveBeenCalled();
    await expect(link.present()).resolves.toMatchObject({
      status: 'completed',
    });
    await expect(link.destroy()).resolves.toBeUndefined();
    await expect(link.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'This Link controller was destroyed.',
      }),
    });
  });

  it('resolves failed after destroy and ignores a second destroy', async () => {
    const link = await createLinkController(client(), configured);
    await expect(link.destroy()).resolves.toBeUndefined();
    await link.destroy();
    await expect(link.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'This Link controller was destroyed.',
      }),
    });
    await expect(link.confirmSetupIntent('seti_after')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'This Link controller was destroyed.',
      }),
    });
    expect(native.presentLinkController).not.toHaveBeenCalled();
    expect(native.confirmLinkControllerSetupIntent).not.toHaveBeenCalled();

    const replacement = await createLinkController(client(), configured);
    await expect(replacement.confirmSetupIntent('seti_new')).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmLinkControllerSetupIntent).toHaveBeenCalledWith({
      clientSecret: 'seti_new',
    });
  });
});
