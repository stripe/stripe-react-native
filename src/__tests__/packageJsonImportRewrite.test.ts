import { transformSync } from '@babel/core';
import fs from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../..');
const sourcePath = path.join(repoRoot, 'src/connect/EmbeddedComponent.tsx');

function packageJsonSpecifiers(envName: string): string[] {
  const output = transformSync(fs.readFileSync(sourcePath, 'utf8'), {
    filename: sourcePath,
    configFile: path.join(repoRoot, 'babel.config.js'),
    babelrc: false,
    envName,
  });
  return [
    ...(output?.code ?? '').matchAll(/["']((?:\.\.\/)+package\.json)["']/g),
  ].map((match) => match[1]!);
}

describe('package.json import rewrite', () => {
  it.each(['test', 'production'])(
    'emits the lib-relative manifest path in the %s env',
    (envName) => {
      expect(packageJsonSpecifiers(envName)).toEqual(['../../../package.json']);
    }
  );
});
