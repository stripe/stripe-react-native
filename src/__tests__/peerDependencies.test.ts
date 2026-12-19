import fs from 'fs';
import path from 'path';
import packageJson from '../../package.json';

describe('peerDependencies', () => {
  it('declares the supported React Native and Expo floors', () => {
    expect(packageJson.peerDependencies['react-native']).toBe('>=0.87.0');
    expect(packageJson.peerDependencies.expo).toBe('>=58.0.0');
    expect(packageJson.peerDependenciesMeta.expo).toEqual({ optional: true });
  });

  it('locks the core package react-native floor at 0.82.0', () => {
    const corePackageJson = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../../packages/core/package.json'),
        'utf8'
      )
    );
    expect(corePackageJson.peerDependencies['react-native']).toBe('>=0.82.0');
  });
});
