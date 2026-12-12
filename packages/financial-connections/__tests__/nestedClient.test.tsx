import React from 'react';
import {
  AppRegistry,
  NativeModules,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  StripeClientProvider,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  useCollectBankAccountForPayment,
  useCollectBankAccountForSetup,
  useFinancialConnectionsAccountsSheet,
  useFinancialConnectionsTokenSheet,
  verifyMicrodepositsForPayment,
  verifyMicrodepositsForSetup,
} from '../src';

const initialise = jest.fn(async () => undefined);

const financialConnectionsNative = {
  collectFinancialConnectionsAccounts: jest.fn(async () => ({
    session: { id: 'fcsess_nested', accounts: [] },
  })),
  collectBankAccountToken: jest.fn(async () => ({
    session: { id: 'fcsess_nested', accounts: [] },
    token: { id: 'btok_nested' },
  })),
  collectBankAccount: jest.fn(async () => ({
    paymentIntent: { id: 'pi_native' },
    setupIntent: { id: 'seti_native' },
  })),
  verifyMicrodeposits: jest.fn(async () => ({
    paymentIntent: { id: 'pi_native' },
    setupIntent: { id: 'seti_native' },
  })),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const bankAccountCollectParams = {
  paymentMethodType: 'USBankAccount',
  paymentMethodData: { billingDetails: { name: 'Test' } },
} as const;

function nestedProviders(rootKey: string, nestedKey: string) {
  const root = createStripeClient({ publishableKey: rootKey });
  const nested = createStripeClient({ publishableKey: nestedKey });
  return ({ children }: { children: React.ReactNode }) => (
    <StripeClientProvider client={root}>
      <StripeClientProvider client={nested}>{children}</StripeClientProvider>
    </StripeClientProvider>
  );
}

async function readySheet<
  T extends { status: string; present: () => Promise<unknown> },
>(
  id: string,
  useSheet: (options: { getConfiguration: () => Promise<any> }) => T,
  configuration: Record<string, unknown>
) {
  const { result } = renderHook(
    () => useSheet({ getConfiguration: async () => configuration }),
    { wrapper: nestedProviders(`pk_${id}_root`, `pk_${id}_nested`) }
  );
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return result;
}

beforeEach(() => {
  Object.values(financialConnectionsNative).forEach((method) =>
    method.mockClear()
  );
  initialise.mockClear();
  Platform.OS = 'ios';
  jest.spyOn(AppRegistry, 'registerHeadlessTask').mockImplementation(() => {});
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeFinancialConnections') {
      return financialConnectionsNative;
    }
    if (name !== 'StripeSdk') {
      throw new Error(`unexpected module ${name}`);
    }
    return { initialise, configure: jest.fn(async () => undefined) };
  }) as typeof TurboModuleRegistry.getEnforcing);
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
  delete NativeModules.NativeUnimoduleProxy;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('financial connections under a nested provider', () => {
  it('collectBankAccountForPayment calls StripeFinancialConnections with the nested client', async () => {
    const result = await readySheet(
      'fc_payment',
      useCollectBankAccountForPayment,
      {
        clientSecret: 'pi_secret',
        ...bankAccountCollectParams,
      }
    );
    await act(async () => {
      await result.current.present();
    });
    expect(financialConnectionsNative.collectBankAccount).toHaveBeenCalledWith(
      true,
      'pi_secret',
      bankAccountCollectParams,
      { publishableKey: 'pk_fc_payment_nested' }
    );
  });

  it('collectBankAccountForSetup calls StripeFinancialConnections with the nested client', async () => {
    const result = await readySheet('fc_setup', useCollectBankAccountForSetup, {
      clientSecret: 'seti_secret',
      ...bankAccountCollectParams,
    });
    await act(async () => {
      await result.current.present();
    });
    expect(financialConnectionsNative.collectBankAccount).toHaveBeenCalledWith(
      false,
      'seti_secret',
      bankAccountCollectParams,
      { publishableKey: 'pk_fc_setup_nested' }
    );
  });

  it('collectBankAccountToken calls StripeFinancialConnections with the nested client', async () => {
    const result = await readySheet(
      'fc_token',
      useFinancialConnectionsTokenSheet,
      { clientSecret: 'fcsess_secret' }
    );
    await act(async () => {
      await result.current.present();
    });
    expect(
      financialConnectionsNative.collectBankAccountToken
    ).toHaveBeenCalledWith(
      'fcsess_secret',
      {},
      {
        publishableKey: 'pk_fc_token_nested',
      }
    );
  });

  it('collectFinancialConnectionsAccounts calls StripeFinancialConnections with the nested client', async () => {
    const result = await readySheet(
      'fc_accounts',
      useFinancialConnectionsAccountsSheet,
      { clientSecret: 'fcsess_secret' }
    );
    await act(async () => {
      await result.current.present();
    });
    expect(
      financialConnectionsNative.collectFinancialConnectionsAccounts
    ).toHaveBeenCalledWith(
      'fcsess_secret',
      {},
      {
        publishableKey: 'pk_fc_accounts_nested',
      }
    );
  });

  it.each([
    [
      'verifyMicrodepositsForPayment',
      verifyMicrodepositsForPayment,
      true,
      'pi_secret',
    ],
    [
      'verifyMicrodepositsForSetup',
      verifyMicrodepositsForSetup,
      false,
      'seti_secret',
    ],
  ] as const)(
    '%s calls StripeFinancialConnections with the nested client',
    async (id, verify, isPaymentIntent, clientSecret) => {
      const { result } = renderHook(() => useStripeClient(), {
        wrapper: nestedProviders(`pk_${id}_root`, `pk_${id}_nested`),
      });
      await waitFor(() =>
        expect(result.current?.publishableKey).toBe(`pk_${id}_nested`)
      );
      await act(async () => {
        await verify(result.current as StripeClient, clientSecret, {
          amounts: [32, 45],
        });
      });
      expect(
        financialConnectionsNative.verifyMicrodeposits
      ).toHaveBeenCalledWith(
        isPaymentIntent,
        clientSecret,
        { amounts: [32, 45] },
        {
          publishableKey: `pk_${id}_nested`,
        }
      );
    }
  );
});
