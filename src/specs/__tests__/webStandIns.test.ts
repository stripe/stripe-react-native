import fs from 'fs';
import path from 'path';
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import {
  StripeWebUnsupportedError,
  unsupportedComponent,
  unsupportedModule,
} from '../webUnsupported';

const specsDir = path.join(__dirname, '..');
const paymentsSpecsDir = path.join(
  __dirname,
  '../../../packages/payments/src/specs'
);
const connectSpecsDir = path.join(
  __dirname,
  '../../../packages/connect/src/specs'
);
const onrampSpecsDir = path.join(
  __dirname,
  '../../../packages/onramp/src/specs'
);

const expectWebUnsupported = (error: unknown) => {
  expect(error).toMatchObject({
    code: 'WebUnsupported',
    name: 'StripeWebUnsupportedError',
  });
  expect(String((error as Error).message)).toContain('not supported on web');
};

const nativeSpecFiles = fs
  .readdirSync(specsDir)
  .filter(
    (name) =>
      name.startsWith('Native') &&
      name.endsWith('.ts') &&
      !name.endsWith('.web.ts')
  );

const paymentsNativeSpecFiles = fs
  .readdirSync(paymentsSpecsDir)
  .filter(
    (name) =>
      name.startsWith('Native') &&
      name.endsWith('.ts') &&
      !name.endsWith('.web.ts') &&
      name !== 'NativeStripePaymentsModule.ts'
  );

const connectNativeSpecFiles = fs.readdirSync(connectSpecsDir).filter(
  (name) =>
    name.startsWith('Native') &&
    name.endsWith('.ts') &&
    !name.endsWith('.web.ts') &&
    // Root loads this TurboModule through nativeStripeConnect, as payments does.
    name !== 'NativeStripeConnectModule.ts'
);

const onrampNativeSpecFiles = fs
  .readdirSync(onrampSpecsDir)
  .filter(
    (name) =>
      name.startsWith('Native') &&
      name.endsWith('.ts') &&
      !name.endsWith('.web.ts')
  );

describe('Native spec web siblings', () => {
  it('requires a .web.ts stub for every Native*.ts spec', () => {
    const missing = nativeSpecFiles.filter(
      (name) =>
        !fs.existsSync(path.join(specsDir, name.replace(/\.ts$/, '.web.ts')))
    );
    expect(missing).toEqual([]);
  });

  it('requires a .web.ts stub for every payments Native*.ts spec', () => {
    const missing = paymentsNativeSpecFiles.filter(
      (name) =>
        !fs.existsSync(
          path.join(paymentsSpecsDir, name.replace(/\.ts$/, '.web.ts'))
        )
    );
    expect(missing).toEqual([]);
  });

  it('requires a .web.ts stub for every connect Native*.ts spec', () => {
    const missing = connectNativeSpecFiles.filter(
      (name) =>
        !fs.existsSync(
          path.join(connectSpecsDir, name.replace(/\.ts$/, '.web.ts'))
        )
    );
    expect(missing).toEqual([]);
  });

  it('requires a .web.ts stub for every onramp Native*.ts spec', () => {
    const missing = onrampNativeSpecFiles.filter(
      (name) =>
        !fs.existsSync(
          path.join(onrampSpecsDir, name.replace(/\.ts$/, '.web.ts'))
        )
    );
    expect(missing).toEqual([]);
  });
});

describe('webUnsupported helpers', () => {
  it('throws StripeWebUnsupportedError from unsupportedModule methods', () => {
    const module = unsupportedModule<{ foo(): void }>('TestModule');
    expect(() => module.foo()).toThrow(StripeWebUnsupportedError);
    try {
      module.foo();
    } catch (error) {
      expect(error).toBeInstanceOf(StripeWebUnsupportedError);
      expect((error as StripeWebUnsupportedError).code).toBe('WebUnsupported');
      expect((error as Error).message).toContain('TestModule.foo()');
    }
  });

  it('throws StripeWebUnsupportedError when an unsupported component mounts', async () => {
    const Component = unsupportedComponent('Probe');
    let captured: unknown;
    class CaptureBoundary extends React.Component<{
      children: React.ReactNode;
    }> {
      state = { ok: true };

      static getDerivedStateFromError() {
        return { ok: false };
      }

      componentDidCatch(error: unknown) {
        captured = error;
      }

      render() {
        return this.state.ok ? this.props.children : null;
      }
    }

    render(
      React.createElement(CaptureBoundary, null, React.createElement(Component))
    );
    await waitFor(() => {
      expect(captured).toBeDefined();
    });
    expectWebUnsupported(captured);
    expect(String((captured as Error).message)).toContain('Probe');
  });
});

describe('Native*.web.ts entries', () => {
  const commandSpecs = new Set([
    'NativeCardField.web.ts',
    'NativeCardForm.web.ts',
    'NativeEmbeddedPaymentElement.web.ts',
  ]);

  nativeSpecFiles.forEach((specFile) => {
    const webFile = specFile.replace(/\.ts$/, '.web.ts');
    const baseName = specFile.replace(/\.ts$/, '');

    it(`loads ${webFile}`, () => {
      const mod = require(`../${baseName}.web`);
      expect(mod).toBeDefined();
    });

    if (commandSpecs.has(webFile)) {
      it(`${webFile} Commands throw on call`, () => {
        const { Commands } = require(`../${baseName}.web`);
        expect(() => Commands.focus()).toThrow(StripeWebUnsupportedError);
      });
    } else if (webFile === 'NativeStripeSdkModule.web.ts') {
      it('NativeStripeSdkModule.web returns inert getConstants', () => {
        const NativeStripeSdk = require('../NativeStripeSdkModule.web').default;
        expect(NativeStripeSdk.getConstants().SYSTEM_INFO.deviceType).toBe(
          'web'
        );
        expect(() => NativeStripeSdk.initialise({})).toThrow(
          StripeWebUnsupportedError
        );
      });
    } else if (webFile === 'NativeOnrampSdkModule.web.ts') {
      it('NativeOnrampSdkModule.web exports null', () => {
        const mod = require('../NativeOnrampSdkModule.web').default;
        expect(mod).toBeNull();
      });
    } else {
      it(`${webFile} default export is a component stub`, () => {
        const mod = require(`../${baseName}.web`);
        expect(typeof mod.default).toBe('function');
      });
    }
  });

  paymentsNativeSpecFiles.forEach((specFile) => {
    const webFile = specFile.replace(/\.ts$/, '.web.ts');
    const baseName = specFile.replace(/\.ts$/, '');

    it(`loads payments ${webFile}`, () => {
      const mod = require(
        `../../../packages/payments/src/specs/${baseName}.web`
      );
      expect(mod).toBeDefined();
    });

    if (commandSpecs.has(webFile)) {
      it(`payments ${webFile} Commands throw on call`, () => {
        const { Commands } = require(
          `../../../packages/payments/src/specs/${baseName}.web`
        );
        expect(() => Commands.focus()).toThrow(/not supported on web/);
      });
    } else {
      it(`payments ${webFile} default export is a component stub`, () => {
        const mod = require(
          `../../../packages/payments/src/specs/${baseName}.web`
        );
        expect(typeof mod.default).toBe('function');
      });
    }
  });

  connectNativeSpecFiles.forEach((specFile) => {
    const webFile = specFile.replace(/\.ts$/, '.web.ts');
    const baseName = specFile.replace(/\.ts$/, '');

    it(`loads connect ${webFile}`, () => {
      const mod = require(
        `../../../packages/connect/src/specs/${baseName}.web`
      );
      expect(mod).toBeDefined();
    });

    if (webFile === 'NativeConnectInlineHost.web.ts') {
      it(`connect ${webFile} Commands throw on call`, () => {
        const { Commands } = require(
          `../../../packages/connect/src/specs/${baseName}.web`
        );
        expect(() => Commands.sheetChanged()).toThrow(/not supported on web/);
      });
    } else {
      it(`connect ${webFile} default export is a component stub`, () => {
        const mod = require(
          `../../../packages/connect/src/specs/${baseName}.web`
        );
        expect(typeof mod.default).toBe('function');
      });
    }
  });

  onrampNativeSpecFiles.forEach((specFile) => {
    const webFile = specFile.replace(/\.ts$/, '.web.ts');
    const baseName = specFile.replace(/\.ts$/, '');

    it(`loads onramp ${webFile}`, () => {
      const mod = require(`../../../packages/onramp/src/specs/${baseName}.web`);
      expect(mod).toBeDefined();
    });

    it(`onramp ${webFile} exports null`, () => {
      const mod = require(
        `../../../packages/onramp/src/specs/${baseName}.web`
      ).default;
      expect(mod).toBeNull();
    });
  });
});

describe('nativeStripeConnect web stand-in', () => {
  it('returns inert getConstants and throws on call', () => {
    const NativeStripeConnect =
      require('../../nativeStripeConnect.web').default;
    expect(NativeStripeConnect.getConstants()).toEqual({});
    expect(() =>
      NativeStripeConnect.pollAndClearPendingStripeConnectUrls()
    ).toThrow(/not supported on web/);
  });
});

describe('web call-time error styles', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('isPlatformPaySupported throws StripeWebUnsupportedError', async () => {
    jest.doMock('../../specs/NativeStripeSdkModule', () =>
      jest.requireActual('../../specs/NativeStripeSdkModule.web')
    );
    jest.doMock('../../nativeStripePayments', () =>
      jest.requireActual('../../nativeStripePayments.web')
    );
    jest.doMock('../../specs/NativeOnrampSdkModule', () =>
      jest.requireActual('../../specs/NativeOnrampSdkModule.web')
    );
    const { isPlatformPaySupported } = jest.requireActual('../../functions');
    try {
      await isPlatformPaySupported();
      throw new Error('expected isPlatformPaySupported to reject');
    } catch (error) {
      expectWebUnsupported(error);
    }
  });

  it('initPaymentSheet returns { error: StripeWebUnsupportedError }', async () => {
    jest.doMock('../NativeStripeSdkModule', () =>
      jest.requireActual('../NativeStripeSdkModule.web')
    );
    jest.doMock('../../nativeStripePayments', () =>
      jest.requireActual('../../nativeStripePayments.web')
    );
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { initPaymentSheet } = jest.requireActual('../../functions');
    const result = await initPaymentSheet({
      merchantDisplayName: 'Test',
    });
    expectWebUnsupported(result.error);
  });

  it('initPaymentSheet with a confirmHandler returns { error: StripeWebUnsupportedError }', async () => {
    const { Platform } = require('react-native');
    const originalOS = Platform.OS;
    Platform.OS = 'web';
    jest.doMock('../NativeStripeSdkModule', () =>
      jest.requireActual('../NativeStripeSdkModule.web')
    );
    jest.doMock('../../nativeStripePayments', () =>
      jest.requireActual('../../nativeStripePayments.web')
    );
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { initPaymentSheet } = jest.requireActual('../../functions');
      const result = await initPaymentSheet({
        merchantDisplayName: 'Test',
        intentConfiguration: {
          mode: { amount: 100, currencyCode: 'USD' },
          confirmHandler: jest.fn(),
        },
      });
      expectWebUnsupported(result.error);
    } finally {
      Platform.OS = originalOS;
    }
  });
});
