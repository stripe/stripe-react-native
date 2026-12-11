import React from 'react';
import * as ReactNative from 'react-native';
import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import {
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  useStripeClient,
} from '@stripe/react-native-core';
import {
  EmbeddedPaymentElementView,
  createEmbeddedPaymentElement,
  useEmbeddedPaymentElement,
} from '../src';
import { embeddedPaymentElementViewProps } from '../src/embeddedPaymentElement';
import type {
  CreateEmbeddedPaymentElementOptions,
  EmbeddedPaymentElementController,
} from '../src';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
    useStripeClient: jest.fn(() => null),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);
const dispatch = jest.fn();

const native = {
  createEmbeddedPaymentElement: jest.fn(),
  confirmEmbeddedPaymentElement: jest.fn(),
  updateEmbeddedPaymentElement: jest.fn(),
  clearEmbeddedPaymentOption: jest.fn(),
  intentCreationCallback: jest.fn(),
  confirmationTokenCreationCallback: jest.fn(),
  customPaymentMethodResultCallback: jest.fn(),
  configureOrderTracking: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const ready: CreateEmbeddedPaymentElementOptions = {
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic',
    },
    onConfirm: async () => ({ clientSecret: 'pi_view_secret_value' }),
  },
};

beforeEach(() => {
  Platform.OS = 'android';
  install.mockReset();
  install.mockResolvedValue(undefined);
  (useStripeClient as jest.Mock).mockReturnValue(null);
  dispatch.mockReset();
  jest
    .spyOn(ReactNative.UIManager, 'dispatchViewManagerCommand')
    .mockImplementation(dispatch);
  Object.values(native).forEach((method) => method.mockReset());
  native.createEmbeddedPaymentElement.mockResolvedValue(null);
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
  DeviceEventEmitter.removeAllListeners(
    'embeddedPaymentElementFormSheetConfirmComplete'
  );
  DeviceEventEmitter.removeAllListeners('embeddedPaymentElementUpdateComplete');
  DeviceEventEmitter.removeAllListeners(
    'embeddedPaymentElementDidUpdateHeight'
  );
  jest.restoreAllMocks();
});

async function element(): Promise<EmbeddedPaymentElementController> {
  return createEmbeddedPaymentElement(
    createStripeClient({ publishableKey: 'pk_view' }),
    ready
  );
}

function dispatchedUpdateRequestId(): string {
  const call = dispatch.mock.calls.find(([, command]) => command === 'update');
  return JSON.parse(call[2][0]).updateRequestId;
}

describe('EmbeddedPaymentElementView', () => {
  it('renders nothing until the hook has a controller', async () => {
    const stripe = createStripeClient({ publishableKey: 'pk_view_hook' });
    const hook = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: () => new Promise(() => undefined),
      })
    );
    const view = render(
      <EmbeddedPaymentElementView element={hook.result.current} />
    );
    expect(view.toJSON()).toBeNull();
    view.unmount();
  });

  it('sends the create-call client on the native view', async () => {
    const provider = createStripeClient({ publishableKey: 'pk_provider' });
    const createClient = createStripeClient({
      publishableKey: 'pk_create',
      stripeAccountId: 'acct_create',
    });
    (useStripeClient as jest.Mock).mockReturnValue(provider);
    const controller = await createEmbeddedPaymentElement(createClient, ready);
    const view = render(<EmbeddedPaymentElementView element={controller} />);
    const node = view.UNSAFE_getByType('EmbeddedPaymentElementView' as never);
    expect(node.props.client).toEqual(resolveClientArgs(createClient));
    expect(node.props.client).not.toEqual(resolveClientArgs(provider));
    expect(node.props.configuration).not.toHaveProperty('client');
    view.unmount();
  });

  it('renders the native view and applies height on Android, including zero', async () => {
    const controller = await element();
    const view = render(<EmbeddedPaymentElementView element={controller} />);
    const node = view.UNSAFE_getByType('EmbeddedPaymentElementView' as never);
    expect(node.props.configuration).toEqual(
      expect.objectContaining({ merchantDisplayName: 'Example Ltd.' })
    );
    expect(node.props.intentConfiguration).toEqual(
      expect.objectContaining({ confirmHandler: true })
    );
    const surfaceId =
      embeddedPaymentElementViewProps(controller)?.configuration
        .confirmSurfaceId;
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 48,
        confirmSurfaceId: surfaceId,
      });
    });
    expect(
      view.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 48 }]));
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 0,
        confirmSurfaceId: surfaceId,
      });
    });
    expect(
      view.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 0 }]));
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: -1,
        confirmSurfaceId: surfaceId,
      });
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 'tall',
        confirmSurfaceId: surfaceId,
      });
    });
    expect(
      view.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 0 }]));
    view.unmount();
  });

  it('ignores a height event from another Android view', async () => {
    const controllerA = await element();
    const controllerB = await element();
    const viewA = render(<EmbeddedPaymentElementView element={controllerA} />);
    const viewB = render(<EmbeddedPaymentElementView element={controllerB} />);
    const surfaceA =
      embeddedPaymentElementViewProps(controllerA)?.configuration
        .confirmSurfaceId;
    const surfaceB =
      embeddedPaymentElementViewProps(controllerB)?.configuration
        .confirmSurfaceId;
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 80,
        confirmSurfaceId: surfaceB,
      });
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 12,
      });
    });
    expect(
      viewA.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).not.toEqual(expect.arrayContaining([{ height: 80 }]));
    expect(
      viewB.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 80 }]));
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 36,
        confirmSurfaceId: surfaceA,
      });
    });
    expect(
      viewA.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 36 }]));
    expect(
      viewB.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.style
    ).toEqual(expect.arrayContaining([{ height: 80 }]));
    viewA.unmount();
    viewB.unmount();
  });

  it('ignores a zero height on iOS', async () => {
    Platform.OS = 'ios';
    const controller = await element();
    const view = render(<EmbeddedPaymentElementView element={controller} />);
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdateHeight', {
        height: 0,
      });
    });
    const style = view.UNSAFE_getByType('EmbeddedPaymentElementView' as never)
      .props.style;
    expect(style).not.toEqual(expect.arrayContaining([{ height: 0 }]));
    view.unmount();
  });

  it('dispatches Android confirm, update, and clear through the mounted view', async () => {
    const controller = await element();
    const view = render(<EmbeddedPaymentElementView element={controller} />);
    const pending = controller.confirm();
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'confirm', []);
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controller)?.configuration
          .confirmSurfaceId,
    });
    await expect(pending).resolves.toEqual({ status: 'completed' });

    const updating = controller.update({
      mode: {
        type: 'payment',
        amount: 20,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'update', [
      expect.stringContaining(
        '"mode":{"type":"payment","amount":20,"currencyCode":"USD","captureMethod":"Automatic"}'
      ),
    ]);
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controller)?.configuration
          .confirmSurfaceId,
      updateRequestId: dispatchedUpdateRequestId(),
    });
    await expect(updating).resolves.toBe('succeeded');
    expect(
      view.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props
        .intentConfiguration.mode.amount
    ).toBe(1099);

    await controller.clear();
    expect(dispatch).toHaveBeenCalledWith(
      expect.any(Number),
      'clearPaymentOption',
      []
    );
    view.unmount();
    await expect(controller.confirm()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    await expect(
      controller.update({
        mode: {
          type: 'payment',
          amount: 9,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    await expect(controller.clear()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
  });

  it('skips an Android command when the mounted view has no native tag', async () => {
    const controller = await element();
    const view = render(<EmbeddedPaymentElementView element={controller} />);
    const renderer =
      require('react-native/Libraries/ReactNative/RendererProxy') as {
        findNodeHandle: (node: unknown) => number | null;
      };
    const findNodeHandle = jest
      .spyOn(renderer, 'findNodeHandle')
      .mockReturnValue(null);
    const pending = controller.confirm();
    expect(dispatch).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controller)?.configuration
          .confirmSurfaceId,
    });
    await expect(pending).resolves.toEqual({ status: 'completed' });
    findNodeHandle.mockRestore();
    view.unmount();
  });

  it('dispatches each controller to its own Android view and client', async () => {
    const handles = new WeakMap<object, number>();
    let nextTag = 10;
    jest.spyOn(ReactNative, 'findNodeHandle').mockImplementation((node) => {
      if (node == null) {
        return undefined;
      }
      const key = node as object;
      const existing = handles.get(key);
      if (existing != null) {
        return existing;
      }
      const assigned = nextTag;
      nextTag += 1;
      handles.set(key, assigned);
      return assigned;
    });
    const clientA = createStripeClient({ publishableKey: 'pk_view_a' });
    const clientB = createStripeClient({
      publishableKey: 'pk_view_b',
      stripeAccountId: 'acct_b',
    });
    const controllerA = await createEmbeddedPaymentElement(clientA, ready);
    const controllerB = await createEmbeddedPaymentElement(clientB, ready);
    const viewA = render(<EmbeddedPaymentElementView element={controllerA} />);
    const viewB = render(<EmbeddedPaymentElementView element={controllerB} />);
    expect(
      viewA.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.client
    ).toEqual(resolveClientArgs(clientA));
    expect(
      viewB.UNSAFE_getByType('EmbeddedPaymentElementView' as never).props.client
    ).toEqual(resolveClientArgs(clientB));

    dispatch.mockClear();
    const pendingA = controllerA.confirm();
    expect(dispatch).toHaveBeenCalledTimes(1);
    const tagA = dispatch.mock.calls[0]?.[0];
    expect(dispatch).toHaveBeenCalledWith(tagA, 'confirm', []);
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'canceled',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerB)?.configuration
          .confirmSurfaceId,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerA)?.configuration
          .confirmSurfaceId,
    });
    await expect(pendingA).resolves.toEqual({ status: 'completed' });

    dispatch.mockClear();
    const pendingB = controllerB.confirm();
    expect(dispatch).toHaveBeenCalledTimes(1);
    const tagB = dispatch.mock.calls[0]?.[0];
    expect(tagB).not.toBe(tagA);
    expect(dispatch).toHaveBeenCalledWith(tagB, 'confirm', []);
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'canceled',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerA)?.configuration
          .confirmSurfaceId,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerB)?.configuration
          .confirmSurfaceId,
    });
    await expect(pendingB).resolves.toEqual({ status: 'completed' });

    viewA.unmount();
    await expect(controllerA.confirm()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    dispatch.mockClear();
    const updatingB = controllerB.update({
      mode: {
        type: 'payment',
        amount: 20,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    expect(dispatch).toHaveBeenCalledWith(tagB, 'update', [
      expect.stringContaining('"amount":20'),
    ]);
    const updateRequestId = dispatchedUpdateRequestId();
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'canceled',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerA)?.configuration
          .confirmSurfaceId,
      updateRequestId,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(controllerB)?.configuration
          .confirmSurfaceId,
      updateRequestId,
    });
    await expect(updatingB).resolves.toBe('succeeded');
    await controllerB.clear();
    expect(dispatch).toHaveBeenCalledWith(tagB, 'clearPaymentOption', []);
    viewB.unmount();
  });

  it('renders nothing for an element that was not created here', () => {
    const unknown = render(
      <EmbeddedPaymentElementView
        element={
          {
            status: 'ready',
            confirm: async () => ({ status: 'completed' }),
            update: async () => 'succeeded',
            clear: async () => undefined,
            destroy: async () => undefined,
          } as EmbeddedPaymentElementController
        }
      />
    );
    expect(unknown.toJSON()).toBeNull();
  });
});
