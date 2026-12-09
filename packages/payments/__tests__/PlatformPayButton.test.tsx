import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { FailedError } from '@stripe/react-native-core';
import { PlatformPayButton } from '../src';
import type { PlatformPayResult } from '../src';

function pay(present: () => Promise<PlatformPayResult>) {
  return { present };
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let step = 0; step < 8; step += 1) {
      await Promise.resolve();
    }
  });
}

describe('PlatformPayButton', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  it('presents on press and reports the result', async () => {
    const present = jest.fn(async () => ({ status: 'completed' as const }));
    const onComplete = jest.fn();
    const view = render(
      <PlatformPayButton
        testID="pay"
        platformPay={pay(present)}
        onComplete={onComplete}
        borderRadius={8}
        style={{ height: 48 }}
      />
    );
    expect(view.getByTestId('platform-pay-native').props.type).toBe(1000);
    expect(view.getByTestId('platform-pay-native').props.appearance).toBe(3);
    expect(view.getByTestId('platform-pay-native').props.borderRadius).toBe(8);
    expect(StyleSheet.flatten(view.getByTestId('pay').props.style)).toEqual(
      expect.objectContaining({ flex: 0 })
    );
    fireEvent.press(view.getByTestId('pay'));
    expect(present).toHaveBeenCalledWith();
    await act(async () => {
      await Promise.resolve();
    });
    expect(onComplete).toHaveBeenCalledWith({ status: 'completed' });
  });

  it('reports a failed result and a thrown error', async () => {
    const present = jest
      .fn()
      .mockResolvedValueOnce({
        status: 'failed',
        error: new FailedError('Card declined'),
      })
      .mockRejectedValueOnce(new FailedError('not ready'))
      .mockRejectedValueOnce('down');
    const onComplete = jest.fn();
    const view = render(
      <PlatformPayButton
        testID="pay"
        platformPay={pay(present)}
        onComplete={onComplete}
        type="checkout"
        appearance="black"
      />
    );
    expect(view.getByTestId('platform-pay-native').props.type).toBe(5);
    expect(view.getByTestId('platform-pay-native').props.appearance).toBe(2);
    fireEvent.press(view.getByTestId('pay'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onComplete).toHaveBeenCalledWith({
      status: 'failed',
      error: expect.objectContaining({ message: 'Card declined' }),
    });
    fireEvent.press(view.getByTestId('pay'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onComplete).toHaveBeenCalledWith({
      status: 'failed',
      error: expect.objectContaining({ message: 'not ready' }),
    });
    fireEvent.press(view.getByTestId('pay'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onComplete).toHaveBeenLastCalledWith({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'The operation failed',
      }),
    });
  });

  it('does not present when disabled and does not require onComplete', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const present = jest.fn(async () => ({ status: 'completed' as const }));
      const view = render(
        <PlatformPayButton testID="pay" platformPay={pay(present)} disabled />
      );
      expect(StyleSheet.flatten(view.getByTestId('pay').props.style)).toEqual(
        expect.objectContaining({ opacity: 0.4 })
      );
      fireEvent.press(view.getByTestId('pay'));
      expect(present).not.toHaveBeenCalled();

      const presentSilent = jest.fn(async () => ({
        status: 'canceled' as const,
      }));
      const silent = render(
        <PlatformPayButton
          testID="silent"
          platformPay={pay(presentSilent)}
          type="googlePayMark"
        />
      );
      expect(silent.getByTestId('platform-pay-native').props.type).toBe(1001);
      fireEvent.press(silent.getByTestId('silent'));
      await flush();
      expect(presentSilent).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('reports a canceled result from present', async () => {
    const present = jest.fn(async () => ({ status: 'canceled' as const }));
    const onComplete = jest.fn();
    const view = render(
      <PlatformPayButton
        testID="pay"
        platformPay={pay(present)}
        onComplete={onComplete}
      />
    );
    fireEvent.press(view.getByTestId('pay'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onComplete).toHaveBeenCalledWith({ status: 'canceled' });
  });

  it('uses the Apple Pay button type and disabled flag', () => {
    Platform.OS = 'ios';
    const view = render(
      <PlatformPayButton
        testID="pay"
        platformPay={pay(async () => ({ status: 'completed' }))}
        type="pay"
      />
    );
    expect(view.getByTestId('platform-pay-native').props.type).toBe(0);
    expect(view.getByTestId('platform-pay-native').props.buttonStyle).toBe(3);
    expect(view.getByTestId('platform-pay-native').props.disabled).toBe(false);

    const disabled = render(
      <PlatformPayButton
        testID="disabled-pay"
        platformPay={pay(async () => ({ status: 'completed' }))}
        type="googlePayMark"
        appearance="whiteOutline"
        disabled
      />
    );
    expect(disabled.getByTestId('platform-pay-native').props.type).toBe(0);
    expect(disabled.getByTestId('platform-pay-native').props.buttonStyle).toBe(
      1
    );
    expect(disabled.getByTestId('platform-pay-native').props.disabled).toBe(
      true
    );
  });

  it('ignores a thrown present when onComplete is omitted', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const present = jest.fn().mockRejectedValue(new FailedError('not ready'));
    const view = render(
      <PlatformPayButton testID="pay" platformPay={pay(present)} type="buy" />
    );
    expect(view.getByTestId('platform-pay-native').props.type).toBe(1);
    try {
      fireEvent.press(view.getByTestId('pay'));
      await flush();
      expect(present).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
