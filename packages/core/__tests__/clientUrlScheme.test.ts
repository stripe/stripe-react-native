import { Platform, TurboModuleRegistry } from 'react-native';
import {
  createStripeClient,
  installedClientUrlScheme,
  installStripeClient,
  pendingClientUrlScheme,
} from '../src/client';

describe('process client url scheme', () => {
  const initialise = jest.fn<Promise<void>, [Record<string, unknown>]>();

  beforeEach(() => {
    Platform.OS = 'ios';
    initialise.mockReset();
    jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
      name: string
    ) => {
      if (name !== 'StripeSdk') {
        throw new Error(`unexpected module ${name}`);
      }
      return {
        initialise,
        configure: jest.fn(async () => undefined),
        createRadarSession: jest.fn(async () => ({ id: 'rse_scheme' })),
      };
    }) as typeof TurboModuleRegistry.getEnforcing);
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reads the installed scheme and the scheme of an install in flight', async () => {
    expect(installedClientUrlScheme()).toBeUndefined();
    expect(pendingClientUrlScheme()).toBeUndefined();

    let releaseInstall = () => {};
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    initialise.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          markStarted();
          releaseInstall = resolve;
        })
    );

    const installing = installStripeClient(
      createStripeClient({
        publishableKey: 'pk_test_scheme',
        iosUrlScheme: 'myapp',
      })
    );
    await started;

    expect(pendingClientUrlScheme()).toBe('myapp');
    expect(installedClientUrlScheme()).toBeUndefined();

    releaseInstall();
    await installing;

    expect(pendingClientUrlScheme()).toBeUndefined();
    expect(installedClientUrlScheme()).toBe('myapp');
  });
});
