import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { PlatformPayButton } from '../src';

describe('PlatformPayButton', () => {
  it('presents and reports the result', async () => {
    const present = jest.fn(async () => ({ status: 'completed' as const }));
    const onComplete = jest.fn();
    const { getByTestId } = render(
      <PlatformPayButton
        platformPay={{ present }}
        onComplete={onComplete}
        testID="pay"
        style={{ height: 48 }}
      />
    );
    fireEvent.press(getByTestId('pay'));
    await Promise.resolve();
    expect(present).toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledWith({ status: 'completed' });
  });

  it('reports a thrown present as failed', async () => {
    const present = jest.fn(async () => {
      throw new Error('nope');
    });
    const onComplete = jest.fn();
    const { getByTestId } = render(
      <PlatformPayButton
        platformPay={{ present }}
        onComplete={onComplete}
        testID="pay"
        style={{ height: 48 }}
      />
    );
    fireEvent.press(getByTestId('pay'));
    await Promise.resolve();
    await Promise.resolve();
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' })
    );
  });
});
