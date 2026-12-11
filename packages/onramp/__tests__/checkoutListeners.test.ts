import { DeviceEventEmitter } from 'react-native';
import { performCheckout } from '../src/checkout';
import type { OnrampNative } from '../src/native';
import { sessionInternals, type SessionInternals } from '../src/session';
import type { OnrampSession } from '../src/types';
import { flush, native, resetNative } from '../testing/native';

jest.mock('../src/session', () => ({
  ...jest.requireActual('../src/session'),
  sessionInternals: jest.fn(),
}));

// createOnramp keeps one session live, so two live checkouts on one
// onrampSessionId only happen here, with session internals stubbed.
const internalsOf = new Map<object, SessionInternals>();
(sessionInternals as jest.Mock).mockImplementation((source: object) =>
  internalsOf.get(source)
);

function stubSession(): { onramp: OnrampSession; end: () => void } {
  const onramp = {} as OnrampSession;
  const internals: SessionInternals = {
    session: onramp,
    native: native as unknown as OnrampNative,
    destroyed: false,
    checkoutRunning: false,
    teardown: new Set(),
  };
  internalsOf.set(onramp, internals);
  return {
    onramp,
    end: () => internals.teardown.forEach((abandon) => abandon()),
  };
}

function pendingCheckout(): (value: object) => void {
  let finish: (value: object) => void = () => {};
  native.performCheckout.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  return (value) => finish(value);
}

beforeEach(() => {
  resetNative();
  internalsOf.clear();
});

it('keeps an id live until its last checkout settles', async () => {
  const first = stubSession();
  const second = stubSession();
  const finishFirst = pendingCheckout();
  const finishSecond = pendingCheckout();
  const firstDone = performCheckout(first.onramp, 'cos_1', async () => 'a');
  const secondDone = performCheckout(second.onramp, 'cos_1', async () => 'b');

  first.end();
  DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
    onrampSessionId: 'cos_1',
  });
  await flush();
  expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
  expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('b');

  finishFirst({
    error: {
      code: 'Failed',
      message: 'Failed to provide checkout client secret',
    },
  });
  await expect(firstDone).rejects.toThrow(
    'This Onramp session has been destroyed.'
  );
  finishSecond({});
  await expect(secondDone).resolves.toBeUndefined();
});
