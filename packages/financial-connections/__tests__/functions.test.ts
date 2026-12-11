import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  CanceledError,
  FailedError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  collectBankAccountForPayment,
  collectBankAccountForSetup,
  collectBankAccountToken,
  collectFinancialConnectionsAccounts,
  setFinancialConnectionsForceNativeFlow,
  verifyMicrodepositsForPayment,
  verifyMicrodepositsForSetup,
} from '../src';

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
  collectFinancialConnectionsAccounts: jest.fn(),
  collectBankAccountToken: jest.fn(),
  collectBankAccount: jest.fn(),
  verifyMicrodeposits: jest.fn(),
  setFinancialConnectionsForceNativeFlow: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const session = {
  id: 'fcsess_123',
  clientSecret: 'fcsess_secret',
  livemode: false,
  accounts: [],
};
const token = {
  id: 'btok_123',
  type: 'BankAccount' as const,
  livemode: false,
  used: false,
  bankAccount: null,
  created: null,
};
const paymentIntent = {
  id: 'pi_123',
  status: 'RequiresConfirmation',
  clientSecret: 'pi_secret',
};
const setupIntent = {
  id: 'seti_123',
  status: 'RequiresConfirmation',
  clientSecret: 'seti_secret',
};
const bankParams = {
  paymentMethodType: 'USBankAccount' as const,
  paymentMethodData: {
    billingDetails: { name: 'Jane Doe', email: 'jane@example.com' },
  },
};
const canceled = {
  error: { code: 'Canceled', message: 'The flow has been canceled.' },
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

function nativeClient(stripe: StripeClient) {
  return resolveClientArgs(stripe);
}

function passedClient(stripe: StripeClient, method: jest.Mock) {
  expect(install).not.toHaveBeenCalled();
  const args = method.mock.calls[method.mock.calls.length - 1];
  expect(args?.[args.length - 1]).toEqual(nativeClient(stripe));
}

beforeEach(() => {
  Platform.OS = 'android';
  install.mockReset();
  install.mockResolvedValue(undefined);
  Object.values(native).forEach((method) => method.mockReset());
  native.setFinancialConnectionsForceNativeFlow.mockResolvedValue(undefined);
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeFinancialConnections') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('financial connections functions', () => {
  it('does not resolve the TurboModule when the functions module loads', () => {
    jest.isolateModules(() => {
      const reactNative = require('react-native');
      const spy = jest.spyOn(reactNative.TurboModuleRegistry, 'getEnforcing');
      require('../src/functions');
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  it('returns the session and installs that client first', async () => {
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    const stripe = client('pk_accounts');
    await expect(
      collectFinancialConnectionsAccounts(stripe, 'fcsess_secret', {
        style: 'alwaysDark',
        connectedAccountId: 'acct_123',
      })
    ).resolves.toEqual({ session });
    passedClient(stripe, native.collectFinancialConnectionsAccounts);
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledWith(
      'fcsess_secret',
      { style: 'alwaysDark', connectedAccountId: 'acct_123' },
      nativeClient(stripe)
    );
  });

  it('passes an empty params object when collect params are omitted', async () => {
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    await collectFinancialConnectionsAccounts(
      client('pk_omit'),
      'fcsess_secret'
    );
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledWith(
      'fcsess_secret',
      {},
      nativeClient(client('pk_omit'))
    );
  });

  it('forwards lifecycle events and removes the listener after success and failure', async () => {
    const remove = jest.fn();
    const addListener = jest
      .spyOn(DeviceEventEmitter, 'addListener')
      .mockReturnValue({ remove } as never);
    const onEvent = jest.fn();
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    await collectFinancialConnectionsAccounts(
      client('pk_event'),
      'fcsess_secret',
      {
        onEvent,
        preCollectedConsent: {
          consent: 'consent_123',
          collectedAt: 1700000000,
        },
      }
    );
    expect(addListener).toHaveBeenCalledWith(
      'onFinancialConnectionsEvent',
      onEvent
    );
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledWith(
      'fcsess_secret',
      {
        preCollectedConsent: {
          consent: 'consent_123',
          collectedAt: 1700000000,
        },
      },
      nativeClient(client('pk_event'))
    );
    expect(remove).toHaveBeenCalledTimes(1);

    native.collectFinancialConnectionsAccounts.mockRejectedValue(
      new Error('bridge down')
    );
    await expect(
      collectFinancialConnectionsAccounts(
        client('pk_event_fail'),
        'fcsess_secret',
        {
          onEvent,
        }
      )
    ).rejects.toMatchObject({ code: 'Failed', message: 'bridge down' });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('listens with the iOS module emitter and reuses it', async () => {
    Platform.OS = 'ios';
    const remove = jest.fn();
    const addListener = jest.fn(() => ({ remove }));
    jest
      .spyOn(NativeEventEmitter.prototype, 'addListener')
      .mockImplementation(
        addListener as unknown as typeof NativeEventEmitter.prototype.addListener
      );
    native.collectBankAccountToken.mockResolvedValue({ session, token });
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    const onEvent = jest.fn();
    await collectBankAccountToken(client('pk_ios_event'), 'fcsess_secret', {
      onEvent,
    });
    await collectFinancialConnectionsAccounts(
      client('pk_ios_reuse'),
      'fcsess_secret',
      {
        onEvent,
      }
    );
    expect(addListener).toHaveBeenCalledWith(
      'onFinancialConnectionsEvent',
      onEvent
    );
    expect(addListener).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('keeps the second call subscribed when the first call finishes', async () => {
    const removes: jest.Mock[] = [];
    jest.spyOn(DeviceEventEmitter, 'addListener').mockImplementation(() => {
      const remove = jest.fn();
      removes.push(remove);
      return { remove } as never;
    });
    let finishFirst: (value: { session: typeof session }) => void = () =>
      undefined;
    native.collectFinancialConnectionsAccounts.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        })
    );
    native.collectFinancialConnectionsAccounts.mockResolvedValueOnce({
      session,
    });
    const firstOnEvent = jest.fn();
    const secondOnEvent = jest.fn();
    const first = collectFinancialConnectionsAccounts(
      client('pk_overlap_first'),
      'fcsess_secret',
      { onEvent: firstOnEvent }
    );
    const second = collectFinancialConnectionsAccounts(
      client('pk_overlap_second'),
      'fcsess_secret',
      { onEvent: secondOnEvent }
    );
    await second;
    expect(removes).toHaveLength(2);
    expect(removes[0]).not.toHaveBeenCalled();
    expect(removes[1]).toHaveBeenCalledTimes(1);
    finishFirst({ session });
    await first;
    expect(removes[0]).toHaveBeenCalledTimes(1);
  });

  it('returns the session and token', async () => {
    native.collectBankAccountToken.mockResolvedValue({ session, token });
    const stripe = client('pk_token');
    await expect(
      collectBankAccountToken(stripe, 'fcsess_secret')
    ).resolves.toEqual({ session, token });
    passedClient(stripe, native.collectBankAccountToken);
    expect(native.collectBankAccountToken).toHaveBeenCalledWith(
      'fcsess_secret',
      {},
      nativeClient(stripe)
    );
  });

  it('throws the native cancel error and a missing payload', async () => {
    native.collectFinancialConnectionsAccounts.mockResolvedValue(canceled);
    await expect(
      collectFinancialConnectionsAccounts(client('pk_cancel'), 'fcsess_secret')
    ).rejects.toBeInstanceOf(CanceledError);
    await expect(
      collectFinancialConnectionsAccounts(client('pk_cancel'), 'fcsess_secret')
    ).rejects.toMatchObject({
      code: 'Canceled',
      message: 'The flow has been canceled.',
    });

    native.collectFinancialConnectionsAccounts.mockResolvedValue({});
    await expect(
      collectFinancialConnectionsAccounts(client('pk_missing'), 'fcsess_secret')
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing Financial Connections session',
    });

    native.collectBankAccountToken.mockResolvedValue({ session });
    await expect(
      collectBankAccountToken(client('pk_missing_token'), 'fcsess_secret')
    ).resolves.toEqual({ session, token: null });
    native.collectBankAccountToken.mockResolvedValue({ session, token: null });
    await expect(
      collectBankAccountToken(client('pk_null_token'), 'fcsess_secret')
    ).resolves.toEqual({ session, token: null });
    native.collectBankAccountToken.mockResolvedValue({ token: null });
    await expect(
      collectBankAccountToken(client('pk_missing_session'), 'fcsess_secret')
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing Financial Connections session',
    });

    native.collectBankAccount.mockResolvedValue({});
    await expect(
      collectBankAccountForPayment(
        client('pk_missing_pi'),
        'pi_secret',
        bankParams
      )
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing PaymentIntent',
    });
    await expect(
      collectBankAccountForSetup(
        client('pk_missing_si'),
        'seti_secret',
        bankParams
      )
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing SetupIntent',
    });
  });

  it('rejects an incomplete preCollectedConsent before calling native', async () => {
    await expect(
      collectFinancialConnectionsAccounts(
        client('pk_consent'),
        'fcsess_secret',
        {
          preCollectedConsent: { consent: '', collectedAt: 1 },
        }
      )
    ).rejects.toMatchObject({
      code: 'Failed',
      message:
        'preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.',
    });
    expect(native.collectFinancialConnectionsAccounts).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('rejects an incomplete preCollectedConsent on every collect entry point', async () => {
    const consentError = {
      code: 'Failed',
      message:
        'preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.',
    };
    const stripe = client('pk_consent_entry');
    await expect(
      collectBankAccountToken(stripe, 'fcsess_secret', {
        preCollectedConsent: { consent: '', collectedAt: 1 },
      })
    ).rejects.toMatchObject(consentError);
    await expect(
      collectBankAccountForPayment(stripe, 'pi_secret', {
        ...bankParams,
        preCollectedConsent: { consent: '', collectedAt: 1 },
      })
    ).rejects.toMatchObject(consentError);
    await expect(
      collectBankAccountForSetup(stripe, 'seti_secret', {
        ...bankParams,
        preCollectedConsent: { consent: '', collectedAt: 1 },
      })
    ).rejects.toMatchObject(consentError);
    await expect(
      collectFinancialConnectionsAccounts(stripe, 'fcsess_secret', {
        preCollectedConsent: { consent: 'consent_123' } as never,
      })
    ).rejects.toMatchObject(consentError);
    await expect(
      collectFinancialConnectionsAccounts(stripe, 'fcsess_secret', {
        preCollectedConsent: {
          consent: 'consent_123',
          collectedAt: Number.NaN,
        },
      })
    ).rejects.toMatchObject(consentError);
    await expect(
      collectBankAccountToken(stripe, 'fcsess_secret', {
        preCollectedConsent: { consent: 'consent_123', collectedAt: Infinity },
      })
    ).rejects.toMatchObject(consentError);
    expect(native.collectFinancialConnectionsAccounts).not.toHaveBeenCalled();
    expect(native.collectBankAccountToken).not.toHaveBeenCalled();
    expect(native.collectBankAccount).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('returns the PaymentIntent or SetupIntent after bank account collection', async () => {
    native.collectBankAccount.mockResolvedValueOnce({ paymentIntent });
    const stripe = client('pk_ach');
    await expect(
      collectBankAccountForPayment(stripe, 'pi_secret', bankParams)
    ).resolves.toEqual(paymentIntent);
    passedClient(stripe, native.collectBankAccount);
    expect(native.collectBankAccount).toHaveBeenCalledWith(
      true,
      'pi_secret',
      bankParams,
      nativeClient(stripe)
    );

    native.collectBankAccount.mockResolvedValueOnce({ setupIntent });
    await expect(
      collectBankAccountForSetup(
        client('pk_ach_setup'),
        'seti_secret',
        bankParams
      )
    ).resolves.toEqual(setupIntent);
    expect(native.collectBankAccount).toHaveBeenLastCalledWith(
      false,
      'seti_secret',
      bankParams,
      nativeClient(client('pk_ach_setup'))
    );
  });

  it('rejects a bank account collect that is not a named US bank account', async () => {
    await expect(
      collectBankAccountForPayment(client('pk_type'), 'pi_secret', {
        ...bankParams,
        paymentMethodType: 'Card',
      } as never)
    ).rejects.toMatchObject({
      message:
        'collectBankAccount currently only accepts the USBankAccount payment method type.',
    });
    await expect(
      collectBankAccountForSetup(client('pk_name'), 'seti_secret', {
        ...bankParams,
        paymentMethodData: { billingDetails: { name: '' } },
      })
    ).rejects.toMatchObject({
      message:
        'You must provide a name when collecting US bank account details.',
    });
    expect(native.collectBankAccount).not.toHaveBeenCalled();
  });

  it('returns the verified intent for amounts or a descriptor code', async () => {
    native.verifyMicrodeposits.mockResolvedValueOnce({ paymentIntent });
    await expect(
      verifyMicrodepositsForPayment(client('pk_micro'), 'pi_secret', {
        amounts: [32, 45],
      })
    ).resolves.toEqual(paymentIntent);
    expect(native.verifyMicrodeposits).toHaveBeenCalledWith(
      true,
      'pi_secret',
      {
        amounts: [32, 45],
      },
      nativeClient(client('pk_micro'))
    );

    native.verifyMicrodeposits.mockResolvedValueOnce({ setupIntent });
    await expect(
      verifyMicrodepositsForSetup(client('pk_micro_setup'), 'seti_secret', {
        descriptorCode: 'SM11AA',
      })
    ).resolves.toEqual(setupIntent);
    expect(native.verifyMicrodeposits).toHaveBeenLastCalledWith(
      false,
      'seti_secret',
      {
        descriptorCode: 'SM11AA',
      },
      nativeClient(client('pk_micro_setup'))
    );
  });

  it('rejects microdeposit params that are not one of amounts or a descriptor', async () => {
    const stripe = client('pk_micro_bad');
    await expect(
      verifyMicrodepositsForPayment(stripe, 'pi_secret', {
        amounts: [32, 45],
        descriptorCode: 'SM11AA',
      } as never)
    ).rejects.toMatchObject({
      message: 'You must provide either amounts OR descriptorCode, not both.',
    });
    await expect(
      verifyMicrodepositsForSetup(stripe, 'seti_secret', {} as never)
    ).rejects.toMatchObject({
      message: 'You must provide either amounts OR descriptorCode, not both.',
    });
    await expect(
      verifyMicrodepositsForPayment(stripe, 'pi_secret', { amounts: [32] })
    ).rejects.toMatchObject({
      message: 'Expected 2 integers in the amounts array, but received 1',
    });
    await expect(
      verifyMicrodepositsForPayment(stripe, 'pi_secret', {
        amounts: [32.5, 45],
      })
    ).rejects.toMatchObject({
      message: 'Expected 2 integers in the amounts array, but received 2',
    });
    expect(native.verifyMicrodeposits).not.toHaveBeenCalled();
  });

  it('throws when the verified intent payload is missing', async () => {
    native.verifyMicrodeposits.mockResolvedValue({});
    await expect(
      verifyMicrodepositsForPayment(client('pk_micro_missing'), 'pi_secret', {
        amounts: [32, 45],
      })
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      verifyMicrodepositsForSetup(
        client('pk_micro_missing_setup'),
        'seti_secret',
        {
          descriptorCode: 'SM11AA',
        }
      )
    ).rejects.toMatchObject({ message: 'Missing SetupIntent' });
  });

  it('rejects a missing client before calling native', async () => {
    await expect(
      collectFinancialConnectionsAccounts(null as never, 'fcsess_secret')
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
    expect(native.collectFinancialConnectionsAccounts).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('applies the iOS native-flow flag and does nothing on Android', async () => {
    Platform.OS = 'ios';
    await setFinancialConnectionsForceNativeFlow(true);
    await setFinancialConnectionsForceNativeFlow(false);
    expect(
      native.setFinancialConnectionsForceNativeFlow
    ).toHaveBeenNthCalledWith(1, true);
    expect(
      native.setFinancialConnectionsForceNativeFlow
    ).toHaveBeenNthCalledWith(2, false);
    expect(install).not.toHaveBeenCalled();

    native.setFinancialConnectionsForceNativeFlow.mockClear();
    (TurboModuleRegistry.getEnforcing as jest.Mock).mockClear();
    Platform.OS = 'android';
    await setFinancialConnectionsForceNativeFlow(true);
    expect(
      native.setFinancialConnectionsForceNativeFlow
    ).not.toHaveBeenCalled();
    expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
  });
});
