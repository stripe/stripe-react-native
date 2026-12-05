import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createAddressSheet } from '../src';
import type { CreateAddressSheetOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  presentAddressSheet: jest.fn(),
  dismissAddressSheet: jest.fn(async () => undefined),
};

const collected = {
  name: 'Jane Doe',
  address: {
    city: 'San Francisco',
    country: 'US',
    line1: '510 Townsend',
    line2: '',
    postalCode: '94103',
    state: 'CA',
  },
  phone: '+15551212',
  isCheckboxSelected: true,
};

const configured: CreateAddressSheetOptions = {
  appearance: { colors: { primary: '#fff' } },
  defaultValues: { name: 'Jane Doe', address: { country: 'US' } },
  additionalFields: { phoneNumber: 'optional', checkboxLabel: 'Ship to this' },
  allowedCountries: ['US', 'GB'],
  autocompleteCountries: ['US'],
  primaryButtonTitle: 'Use this address',
  sheetTitle: 'Shipping address',
};

function client(publishableKey = 'pk_test_address_sheet'): StripeClient {
  return createStripeClient({ publishableKey });
}

async function flush(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  Platform.OS = 'android';
  native.presentAddressSheet.mockReset();
  native.dismissAddressSheet.mockReset();
  native.presentAddressSheet.mockResolvedValue({});
  native.dismissAddressSheet.mockResolvedValue(undefined);
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('createAddressSheet', () => {
  it('keeps iOS presentation off the create options', () => {
    const created: CreateAddressSheetOptions = {
      sheetTitle: 'Address',
      // @ts-expect-error ios presentation is present-time only
      iosPresentationStyle: 'pageSheet',
    };
    void created;
  });

  it('creates without calling native', async () => {
    const sheet = await createAddressSheet(client(), configured);
    expect(sheet.status).toBe('ready');
    expect(native.presentAddressSheet).not.toHaveBeenCalled();
    expect(native.dismissAddressSheet).not.toHaveBeenCalled();
  });

  it('merges create and present options and passes the resolved client, not an install', async () => {
    const stripe = client();
    const sheet = await createAddressSheet(stripe, configured);
    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await sheet.present();
    expect(native.presentAddressSheet).toHaveBeenCalledWith(
      {
        appearance: configured.appearance,
        defaultValues: configured.defaultValues,
        additionalFields: configured.additionalFields,
        allowedCountries: configured.allowedCountries,
        autocompleteCountries: configured.autocompleteCountries,
        primaryButtonTitle: configured.primaryButtonTitle,
        sheetTitle: configured.sheetTitle,
      },
      resolveClientArgs(stripe)
    );
  });

  it('two controllers on two different clients each present with their own key', async () => {
    const stripeA = client('pk_test_a');
    const stripeB = client('pk_test_b');
    const sheetA = await createAddressSheet(stripeA, { sheetTitle: 'A' });
    const sheetB = await createAddressSheet(stripeB, { sheetTitle: 'B' });

    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await sheetA.present();
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      { sheetTitle: 'A' },
      resolveClientArgs(stripeA)
    );

    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await sheetB.present();
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      { sheetTitle: 'B' },
      resolveClientArgs(stripeB)
    );
    expect(resolveClientArgs(stripeA)).not.toEqual(resolveClientArgs(stripeB));
  });

  it('resolves completed with the collected address', async () => {
    const sheet = await createAddressSheet(client(), configured);
    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await expect(sheet.present()).resolves.toEqual({
      status: 'completed',
      address: collected,
    });
    expect(sheet.status).toBe('ready');
  });

  it('resolves canceled', async () => {
    const sheet = await createAddressSheet(client(), {});
    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The flow has been canceled.' },
    });
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
    expect(sheet.status).toBe('ready');

    native.presentAddressSheet.mockResolvedValueOnce({});
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
    native.presentAddressSheet.mockResolvedValueOnce(null);
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
  });

  it('resolves failed with a StripeError', async () => {
    const sheet = await createAddressSheet(client(), {});
    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'No publishable key set.' },
    });
    const failed = await sheet.present();
    expect(failed).toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'No publishable key set.',
      }),
    });
    if (failed.status === 'failed') {
      expect(failed.error).toBeInstanceOf(FailedError);
    }
    expect(sheet.status).toBe('ready');
  });

  it('surfaces a configuration/appearance error at present time rather than a create-time throw', async () => {
    const createError = createAddressSheet(client(), {
      appearance: { colors: { primary: 'not-a-color' } },
    });
    await expect(createError).resolves.toBeDefined();
    const sheet = await createError;
    expect(sheet.status).toBe('ready');

    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad appearance' },
    });
    const failed = await sheet.present();
    expect(failed).toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'Bad appearance',
      }),
    });
    expect(sheet.status).toBe('ready');
  });

  it('resolves present when the sheet is dismissed', async () => {
    const stripe = client();
    const sheet = await createAddressSheet(stripe, { sheetTitle: 'Address' });
    let release: (value: unknown) => void = () => undefined;
    native.presentAddressSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    let settled = false;
    const pending = sheet.present().then((result) => {
      settled = true;
      return result;
    });
    await flush();
    expect(settled).toBe(false);
    expect(sheet.status).toBe('presenting');
    expect(native.presentAddressSheet).toHaveBeenCalledWith(
      { sheetTitle: 'Address' },
      resolveClientArgs(stripe)
    );
    release({ result: collected });
    await expect(pending).resolves.toEqual({
      status: 'completed',
      address: collected,
    });
    expect(sheet.status).toBe('ready');
  });

  it('overrides defaultValues for that presentation and ignores iOS chrome on Android', async () => {
    const stripe = client();
    const sheet = await createAddressSheet(stripe, configured);
    const override = { name: 'Updated', phone: '555' };
    native.presentAddressSheet.mockResolvedValue({ result: collected });
    await sheet.present({
      defaultValues: override,
      iosPresentationStyle: 'pageSheet',
      iosAnimationStyle: 'slide',
    });
    expect(native.presentAddressSheet).toHaveBeenCalledWith(
      {
        appearance: configured.appearance,
        defaultValues: override,
        additionalFields: configured.additionalFields,
        allowedCountries: configured.allowedCountries,
        autocompleteCountries: configured.autocompleteCountries,
        primaryButtonTitle: configured.primaryButtonTitle,
        sheetTitle: configured.sheetTitle,
      },
      resolveClientArgs(stripe)
    );

    Platform.OS = 'ios';
    await sheet.present({ iosPresentationStyle: 'formSheet' });
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({ presentationStyle: 'formSheet' }),
      resolveClientArgs(stripe)
    );
    await sheet.present({ iosAnimationStyle: 'dissolve' });
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({ animationStyle: 'dissolve' }),
      resolveClientArgs(stripe)
    );
    await sheet.present({
      defaultValues: override,
      iosPresentationStyle: 'pageSheet',
      iosAnimationStyle: 'curl',
    });
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        defaultValues: override,
        presentationStyle: 'pageSheet',
        animationStyle: 'curl',
      }),
      resolveClientArgs(stripe)
    );
  });

  it('destroys while presenting and resolves rather than hanging', async () => {
    const sheet = await createAddressSheet(client(), { sheetTitle: 'Address' });
    let release: (value: unknown) => void = () => undefined;
    native.presentAddressSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const pending = sheet.present();
    await flush();
    expect(sheet.status).toBe('presenting');

    const destroyed = sheet.destroy();
    await flush();
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);

    release({
      error: { code: 'Canceled', message: 'The flow has been canceled.' },
    });
    await expect(pending).resolves.toEqual({ status: 'canceled' });
    await destroyed;
    expect(sheet.status).toBe('destroyed');
  });

  it('throws when present fails before dismiss and when the controller is destroyed', async () => {
    const sheet = await createAddressSheet(client(), {});
    native.presentAddressSheet.mockRejectedValueOnce(
      new Error('sheet failed to open')
    );
    await expect(sheet.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'sheet failed to open',
    });
    expect(sheet.status).toBe('ready');

    native.presentAddressSheet.mockImplementationOnce(async () => {
      await sheet.destroy();
      return { result: collected };
    });
    await expect(sheet.present()).resolves.toEqual({
      status: 'completed',
      address: collected,
    });
    expect(sheet.status).toBe('destroyed');
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);

    await sheet.destroy();
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);
    await expect(sheet.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Address Sheet has been destroyed.',
    });
    await expect(sheet.present()).rejects.toBeInstanceOf(FailedError);
    expect(native.presentAddressSheet).toHaveBeenCalledTimes(2);

    const failing = await createAddressSheet(client(), {});
    native.dismissAddressSheet.mockRejectedValueOnce(new Error('already gone'));
    await expect(failing.destroy()).rejects.toMatchObject({
      code: 'Failed',
      message: 'already gone',
    });
    expect(failing.status).toBe('destroyed');
    await expect(failing.present()).rejects.toMatchObject({
      message: 'This Address Sheet has been destroyed.',
    });
  });
});
