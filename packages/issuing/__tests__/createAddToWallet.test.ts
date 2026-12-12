import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { canAddCardToWallet } from '../src/canAddCardToWallet';
import {
  AddToWalletController,
  createAddToWallet,
} from '../src/createAddToWallet';

const native = {
  canAddCardToWallet: jest.fn(),
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_issuing' });
}

const card = {
  primaryAccountIdentifier: 'V-123',
  name: 'Ada Lovelace',
  description: 'Company card',
  lastFour: '4242',
  brand: 'Visa',
};

const token = {
  id: 'tok_yellow',
  network: 4,
  serviceProvider: 4,
  fpanLastFour: '4242',
  dpanLastFour: '9999',
};

const originalGetEnforcing = TurboModuleRegistry.getEnforcing;

beforeEach(() => {
  native.canAddCardToWallet.mockReset();
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeIssuing') {
      return native;
    }
    if (name === 'PlatformConstants') {
      return originalGetEnforcing(name);
    }
    throw new Error(`unexpected module ${name}`);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('canAddCardToWallet', () => {
  it('forwards the client and the card identifiers', async () => {
    const stripe = client();
    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: true,
      details: { token },
    });

    await expect(
      canAddCardToWallet(stripe, {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
        testEnv: true,
        hasPairedAppleWatch: true,
        supportsTapToPay: false,
      })
    ).resolves.toEqual({ canAddCard: true, details: { token } });

    expect(native.canAddCardToWallet).toHaveBeenCalledWith({
      client: { publishableKey: 'pk_test_issuing' },
      primaryAccountIdentifier: null,
      cardLastFour: '4242',
      cardBrand: 'Visa',
      testEnv: true,
      hasPairedAppleWatch: true,
      supportsTapToPay: false,
    });
  });

  it('defaults platform flags and throws when the bridge returns an error', async () => {
    native.canAddCardToWallet.mockResolvedValue({
      error: {
        code: 'Failed',
        message: 'Google TapAndPay dependency not found.',
      },
    });

    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: 'V-123',
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Google TapAndPay dependency not found.',
    });
    expect(native.canAddCardToWallet).toHaveBeenCalledWith(
      expect.objectContaining({
        testEnv: false,
        hasPairedAppleWatch: false,
        supportsTapToPay: true,
      })
    );
  });

  it('throws when cardLastFour or cardBrand is missing', async () => {
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: ' ',
        cardBrand: 'Visa',
      })
    ).rejects.toThrow('cardLastFour is required.');
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: '',
      })
    ).rejects.toThrow('cardBrand is required.');
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: undefined as unknown as string,
        cardBrand: undefined as unknown as string,
      })
    ).rejects.toThrow('cardLastFour is required.');
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: undefined as unknown as string,
      })
    ).rejects.toThrow('cardBrand is required.');
    expect(native.canAddCardToWallet).not.toHaveBeenCalled();
    native.canAddCardToWallet.mockResolvedValue(null);
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toThrow('canAddCardToWallet did not return canAddCard.');
    native.canAddCardToWallet.mockResolvedValue({
      error: { code: 'Failed', message: 'Wallet is unavailable.' },
    });
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toMatchObject({ message: 'Wallet is unavailable.' });
  });

  it('throws when the native module rejects or omits canAddCard', async () => {
    native.canAddCardToWallet.mockRejectedValue(new Error('bridge down'));
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toBeInstanceOf(FailedError);

    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: false,
      details: 'unsupported',
    });
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).resolves.toEqual({ canAddCard: false, details: undefined });

    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: true,
      details: { token: 'not-a-token', status: 'NOT_A_STATUS' },
    });
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).resolves.toEqual({ canAddCard: true, details: {} });

    native.canAddCardToWallet.mockResolvedValue({});
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toThrow('canAddCardToWallet did not return canAddCard.');

    native.canAddCardToWallet.mockRejectedValue('bridge down');
    await expect(
      canAddCardToWallet(client(), {
        primaryAccountIdentifier: null,
        cardLastFour: '4242',
        cardBrand: 'Visa',
      })
    ).rejects.toMatchObject({ message: 'bridge down' });
  });
});

describe('createAddToWallet', () => {
  it('returns an ineligible controller instead of throwing', async () => {
    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: false,
      details: { status: 'CARD_ALREADY_EXISTS', token },
    });

    const controller = await createAddToWallet(client(), {
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
      testEnv: true,
    });

    expect(controller).toBeInstanceOf(AddToWalletController);
    expect(controller.status).toBe('ineligible');
    expect(controller.details).toEqual({
      status: 'CARD_ALREADY_EXISTS',
      token,
    });

    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: false,
      details: { status: 'MISSING_CONFIGURATION' },
    });
    const missing = await createAddToWallet(client(), {
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    });
    expect(missing.status).toBe('ineligible');
    expect(missing.details).toEqual({ status: 'MISSING_CONFIGURATION' });
    await controller.destroy();
    expect(controller.status).toBe('destroyed');
    expect(controller.details).toBeUndefined();
  });

  it('stores the yellow-path token when the card can be added', async () => {
    const stripe = createStripeClient({
      publishableKey: 'pk_test_connected',
      stripeAccountId: 'acct_issuing',
    });
    native.canAddCardToWallet.mockResolvedValue({
      canAddCard: true,
      details: { token, status: 'CARD_EXISTS_ON_PAIRED_DEVICE' },
    });

    const controller = await createAddToWallet(stripe, {
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
      isBounceProvisioned: true,
      supportsTapToPay: false,
    });

    expect(controller.status).toBe('ready');
    expect(controller.client).toBe(stripe);
    expect(controller.details?.token).toEqual(token);
    expect(controller.details?.status).toBe('CARD_EXISTS_ON_PAIRED_DEVICE');
    expect(controller.isBounceProvisioned).toBe(true);
    expect(controller.supportsTapToPay).toBe(false);
    expect(native.canAddCardToWallet).toHaveBeenCalledWith(
      expect.objectContaining({
        cardLastFour: '4242',
        cardBrand: 'Visa',
        primaryAccountIdentifier: 'V-123',
        supportsTapToPay: false,
        client: {
          publishableKey: 'pk_test_connected',
          stripeAccountId: 'acct_issuing',
        },
      })
    );
  });

  it('throws for a missing ephemeral key or card fields before calling native', async () => {
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: null as unknown as object,
        cardDetails: card,
      })
    ).rejects.toThrow('ephemeralKey is required.');
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: { secret: 'ek_test' },
        cardDetails: undefined as unknown as typeof card,
      })
    ).rejects.toThrow('cardDetails.name is required.');
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: { secret: 'ek_test' },
        cardDetails: { ...card, name: ' ' },
      })
    ).rejects.toThrow('cardDetails.name is required.');
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: { secret: 'ek_test' },
        cardDetails: { ...card, description: '' },
      })
    ).rejects.toThrow('cardDetails.description is required.');
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: { secret: 'ek_test' },
        cardDetails: { ...card, lastFour: '' },
      })
    ).rejects.toThrow('cardDetails.lastFour is required.');
    await expect(
      createAddToWallet(client(), {
        ephemeralKey: { secret: 'ek_test' },
        cardDetails: { ...card, brand: '' },
      })
    ).rejects.toThrow('cardDetails.brand is required.');
    expect(native.canAddCardToWallet).not.toHaveBeenCalled();
  });
});
