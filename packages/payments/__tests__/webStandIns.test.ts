import fs from 'fs';
import path from 'path';
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { StripeWebUnsupportedError } from '@stripe/react-native-core';

const specsDir = path.join(__dirname, '../src/specs');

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
      !name.endsWith('.web.ts') &&
      name !== 'NativeStripePaymentsModule.ts'
  );

describe('Native spec web siblings', () => {
  it('requires a .web.ts stub for every component Native*.ts spec', () => {
    const missing = nativeSpecFiles.filter(
      (name) =>
        !fs.existsSync(path.join(specsDir, name.replace(/\.ts$/, '.web.ts')))
    );
    expect(missing).toEqual([]);
  });
});

describe('Native*.web.ts entries', () => {
  nativeSpecFiles.forEach((specFile) => {
    const webFile = specFile.replace(/\.ts$/, '.web.ts');
    const baseName = specFile.replace(/\.ts$/, '');

    it(`loads ${webFile}`, () => {
      const mod = require(`../src/specs/${baseName}.web`);
      expect(mod).toBeDefined();
    });

    if (require(`../src/specs/${baseName}.web`).Commands != null) {
      it(`${webFile} Commands throw on call`, () => {
        const { Commands } = require(`../src/specs/${baseName}.web`);
        expect(() => Commands.focus()).toThrow(StripeWebUnsupportedError);
        try {
          Commands.focus();
        } catch (error) {
          expectWebUnsupported(error);
          expect(String((error as Error).message)).toContain('focus()');
        }
      });
    } else {
      it(`${webFile} throws when the component mounts`, async () => {
        const mod = require(`../src/specs/${baseName}.web`);
        expect(typeof mod.default).toBe('function');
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
          React.createElement(
            CaptureBoundary,
            null,
            React.createElement(mod.default)
          )
        );
        await waitFor(() => {
          expect(captured).toBeDefined();
        });
        expectWebUnsupported(captured);
      });
    }
  });
});
