import * as core from '@stripe/react-native-core';
import * as financialConnections from '../src';

const NOT_REEXPORTED = ['ANDROID_MIN_SDK', 'IOS_DEPLOYMENT_TARGET'] as const;

describe('@stripe/react-native-financial-connections platform floor', () => {
  it('does not re-export the core platform floor', () => {
    for (const name of NOT_REEXPORTED) {
      expect(Object.keys(core)).toContain(name);
      expect(
        Object.prototype.hasOwnProperty.call(financialConnections, name)
      ).toBe(false);
    }
    expect(core.ANDROID_MIN_SDK).toBe(24);
    expect(core.IOS_DEPLOYMENT_TARGET).toBe('15.0');
  });
});
