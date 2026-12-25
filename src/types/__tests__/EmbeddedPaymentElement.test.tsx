import React from 'react';
import { Platform, type EventSubscription } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  useEmbeddedPaymentElement,
  type EmbeddedPaymentElementConfiguration,
  type EmbeddedPaymentElementResult,
  type UseEmbeddedPaymentElementResult,
} from '../EmbeddedPaymentElement';
import { addListener } from '../../events';
import { Commands } from '../../specs/NativeEmbeddedPaymentElement';
import * as PaymentSheetTypes from '../PaymentSheet';

type ListenerEntry = {
  event: string;
  handler: (payload: any) => void;
  remove: jest.Mock;
};

let listeners: ListenerEntry[] = [];

jest.mock('../../events', () => ({
  addListener: jest.fn(),
}));

jest.mock('../../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    createEmbeddedPaymentElement: jest.fn().mockResolvedValue(undefined),
    confirmEmbeddedPaymentElement: jest.fn(),
    updateEmbeddedPaymentElement: jest.fn(),
    clearEmbeddedPaymentOption: jest.fn(),
  },
}));

jest.mock('../../specs/NativeEmbeddedPaymentElement', () => {
  const MockReact = require('react');
  const { View } = require('react-native');

  const MockNativeEmbeddedPaymentElement = MockReact.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<unknown>) =>
      MockReact.createElement(View, { ...props, ref })
  );

  return {
    __esModule: true,
    default: MockNativeEmbeddedPaymentElement,
    Commands: {
      confirm: jest.fn(),
      update: jest.fn(),
      clearPaymentOption: jest.fn(),
    },
  };
});

const INTENT_CONFIG: PaymentSheetTypes.IntentConfiguration = {
  mode: {
    type: 'payment',
    amount: 1099,
    currencyCode: 'USD',
    captureMethod: PaymentSheetTypes.CaptureMethod.Automatic,
  },
  confirmHandler: jest.fn(),
};

const ELEMENT_CONFIG: EmbeddedPaymentElementConfiguration = {
  merchantDisplayName: 'Example Inc.',
};

function listenersFor(event: string) {
  return listeners.filter((entry) => entry.event === event);
}

function emit(event: string, payload: unknown) {
  for (const entry of [...listenersFor(event)]) {
    entry.handler(payload);
  }
}

function renderHookComponent(
  onRender: (value: UseEmbeddedPaymentElementResult) => void
) {
  function Harness({ count: _count }: { count: number }) {
    const result = useEmbeddedPaymentElement(INTENT_CONFIG, ELEMENT_CONFIG);
    onRender(result);
    return result.embeddedPaymentElementView;
  }

  return Harness;
}

const originalOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  listeners = [];
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: 'android',
  });
  jest.mocked(addListener).mockImplementation((event, handler) => {
    const entry: ListenerEntry = {
      event,
      handler: handler as (payload: any) => void,
      remove: jest.fn(() => {
        listeners = listeners.filter((item) => item !== entry);
      }),
    };
    listeners.push(entry);
    return { remove: entry.remove } as unknown as EventSubscription;
  });
});

afterEach(() => {
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: originalOS,
  });
});

it('subscribes to payment option updates once across re-renders', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  const { rerender, unmount } = render(<Harness count={0} />);
  await act(async () => {});

  const initialSub = listenersFor(
    'embeddedPaymentElementDidUpdatePaymentOption'
  );
  expect(initialSub).toHaveLength(1);
  expect(initialSub[0]!.remove).not.toHaveBeenCalled();

  rerender(<Harness count={1} />);
  rerender(<Harness count={2} />);

  expect(
    listenersFor('embeddedPaymentElementDidUpdatePaymentOption')
  ).toHaveLength(1);
  expect(initialSub[0]!.remove).not.toHaveBeenCalled();
  expect(latest.paymentOption).toBeNull();

  unmount();
  expect(initialSub[0]!.remove).toHaveBeenCalledTimes(1);
});

it('removes Android confirm listener when unmounted before completion', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  const { unmount } = render(<Harness count={0} />);
  await act(async () => {});

  act(() => {
    latest.confirm();
  });

  const confirmSubs = listenersFor(
    'embeddedPaymentElementFormSheetConfirmComplete'
  );
  expect(confirmSubs).toHaveLength(1);
  expect(Commands.confirm).toHaveBeenCalledTimes(1);

  unmount();
  expect(confirmSubs[0]!.remove).toHaveBeenCalledTimes(1);
});

it('removes Android confirm listener and rejects if Commands.confirm throws', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  render(<Harness count={0} />);
  await act(async () => {});

  jest.mocked(Commands.confirm).mockImplementationOnce(() => {
    throw new Error('confirm dispatch failed');
  });

  await expect(latest.confirm()).rejects.toThrow('confirm dispatch failed');
  expect(
    listenersFor('embeddedPaymentElementFormSheetConfirmComplete')
  ).toHaveLength(0);
});

it('resolves Android confirm and removes its listener on completion', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  render(<Harness count={0} />);
  await act(async () => {});

  let promise!: Promise<EmbeddedPaymentElementResult>;
  act(() => {
    promise = latest.confirm();
  });
  const confirmSubs = listenersFor(
    'embeddedPaymentElementFormSheetConfirmComplete'
  );
  expect(confirmSubs).toHaveLength(1);

  const result: EmbeddedPaymentElementResult = { status: 'completed' };
  emit('embeddedPaymentElementFormSheetConfirmComplete', result);

  await expect(promise).resolves.toEqual(result);
  expect(confirmSubs[0]!.remove).toHaveBeenCalledTimes(1);
});

it('cleans up all overlapping Android confirm listeners on unmount', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  const { unmount } = render(<Harness count={0} />);
  await act(async () => {});

  act(() => {
    latest.confirm();
    latest.confirm();
  });

  const confirmSubs = listenersFor(
    'embeddedPaymentElementFormSheetConfirmComplete'
  );
  expect(confirmSubs).toHaveLength(2);

  unmount();
  expect(confirmSubs[0]!.remove).toHaveBeenCalledTimes(1);
  expect(confirmSubs[1]!.remove).toHaveBeenCalledTimes(1);
});

it('removes Android update listener when unmounted before completion', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  const { unmount } = render(<Harness count={0} />);
  await act(async () => {});

  act(() => {
    latest.update(INTENT_CONFIG);
  });

  const updateSubs = listenersFor('embeddedPaymentElementUpdateComplete');
  expect(updateSubs).toHaveLength(1);
  expect(Commands.update).toHaveBeenCalledTimes(1);

  unmount();
  expect(updateSubs[0]!.remove).toHaveBeenCalledTimes(1);
});

it('rejects Android update without registering a listener if serialization fails', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  render(<Harness count={0} />);
  await act(async () => {});

  const circular: Record<string, unknown> = {};
  circular.self = circular;

  await expect(
    latest.update(circular as unknown as PaymentSheetTypes.IntentConfiguration)
  ).rejects.toThrow(TypeError);
  expect(listenersFor('embeddedPaymentElementUpdateComplete')).toHaveLength(0);
  expect(Commands.update).not.toHaveBeenCalled();
});

it('removes Android update listener and rejects if Commands.update throws', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  render(<Harness count={0} />);
  await act(async () => {});

  jest.mocked(Commands.update).mockImplementationOnce(() => {
    throw new Error('update dispatch failed');
  });

  await expect(latest.update(INTENT_CONFIG)).rejects.toThrow(
    'update dispatch failed'
  );
  expect(listenersFor('embeddedPaymentElementUpdateComplete')).toHaveLength(0);
});

it.each([[{ status: 'succeeded' }], [null]])(
  'resolves Android update with %p and removes its listener on completion',
  async (payload) => {
    let latest!: UseEmbeddedPaymentElementResult;
    const Harness = renderHookComponent((value) => {
      latest = value;
    });

    render(<Harness count={0} />);
    await act(async () => {});

    let promise!: Promise<unknown>;
    act(() => {
      promise = latest.update(INTENT_CONFIG) as unknown as Promise<unknown>;
    });
    const updateSubs = listenersFor('embeddedPaymentElementUpdateComplete');
    expect(updateSubs).toHaveLength(1);

    emit('embeddedPaymentElementUpdateComplete', payload);

    await expect(promise).resolves.toEqual(payload);
    expect(updateSubs[0]!.remove).toHaveBeenCalledTimes(1);
  }
);

it('cleans up all overlapping Android update listeners on unmount', async () => {
  let latest!: UseEmbeddedPaymentElementResult;
  const Harness = renderHookComponent((value) => {
    latest = value;
  });

  const { unmount } = render(<Harness count={0} />);
  await act(async () => {});

  act(() => {
    latest.update(INTENT_CONFIG);
    latest.update(INTENT_CONFIG);
  });

  const updateSubs = listenersFor('embeddedPaymentElementUpdateComplete');
  expect(updateSubs).toHaveLength(2);

  unmount();
  expect(updateSubs[0]!.remove).toHaveBeenCalledTimes(1);
  expect(updateSubs[1]!.remove).toHaveBeenCalledTimes(1);
});
