import * as issuing from '../src';
import { AddToWalletButton } from '../src/AddToWalletButton';
import { canAddCardToWallet } from '../src/canAddCardToWallet';
import {
  AddToWalletController,
  createAddToWallet,
} from '../src/createAddToWallet';
import { useAddToWallet } from '../src/useAddToWallet';

describe('@stripe/react-native-issuing public API', () => {
  it('exports the wallet provisioning surface and not the legacy props', () => {
    expect(Object.keys(issuing).sort()).toEqual(
      [
        'AddToWalletButton',
        'AddToWalletController',
        'canAddCardToWallet',
        'createAddToWallet',
        'useAddToWallet',
      ].sort()
    );
    expect(issuing).not.toHaveProperty('ANDROID_MIN_SDK');
    expect(issuing).not.toHaveProperty('IOS_DEPLOYMENT_TARGET');
    expect(issuing).not.toHaveProperty('rejectDisabledNewArchitecture');
    expect(issuing).not.toHaveProperty('isCardInWallet');
    expect(issuing).not.toHaveProperty('usePlatformPay');
  });

  it('binds each wallet export to the module that implements it', () => {
    expect(issuing.AddToWalletButton).toBe(AddToWalletButton);
    expect(issuing.AddToWalletController).toBe(AddToWalletController);
    expect(issuing.canAddCardToWallet).toBe(canAddCardToWallet);
    expect(issuing.createAddToWallet).toBe(createAddToWallet);
    expect(issuing.useAddToWallet).toBe(useAddToWallet);
  });
});
