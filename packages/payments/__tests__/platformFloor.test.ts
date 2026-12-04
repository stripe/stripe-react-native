import * as core from '@stripe/react-native-core';
import * as payments from '../src';

describe('@stripe/react-native-payments platform floor', () => {
  it('binds the core platform floor', () => {
    expect(payments.ANDROID_MIN_SDK).toBe(core.ANDROID_MIN_SDK);
    expect(payments.IOS_DEPLOYMENT_TARGET).toBe(core.IOS_DEPLOYMENT_TARGET);
    expect(payments.rejectDisabledNewArchitecture).toBe(
      core.rejectDisabledNewArchitecture
    );
  });
});
