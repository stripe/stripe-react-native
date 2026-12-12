import { transformSync } from '@babel/core';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../..');

function packageJsonSpecifiers(
  file: string,
  source: string,
  configFile: string,
  envName: string
): string[] {
  const filename = path.join(repoRoot, file);
  const output = transformSync(source, {
    filename,
    configFile: path.join(repoRoot, configFile),
    babelrc: false,
    envName,
  });
  return [
    ...(output?.code ?? '').matchAll(/["']((?:\.\.\/)+package\.json)["']/g),
  ].map((match) => match[1]!);
}

describe('package.json import rewrite', () => {
  // No root source imports the manifest after the package split, so transform a
  // module at the depth the root sources used.
  it.each(['test', 'production'])(
    'emits the lib-relative manifest path in the %s env',
    (envName) => {
      expect(
        packageJsonSpecifiers(
          'src/feature/Component.tsx',
          "import pjson from '../../package.json';\nexport default pjson;\n",
          'babel.config.js',
          envName
        )
      ).toEqual(['../../../package.json']);
    }
  );

  it.each(['test', 'production'])(
    'rewrites the Connect package manifest import in the %s env',
    (envName) => {
      expect(
        packageJsonSpecifiers(
          'packages/connect/src/connectPage.ts',
          "import x from '../package.json';\nexport default x;\n",
          'packages/connect/babel.config.js',
          envName
        )
      ).toEqual(['../../package.json']);
    }
  );
});
