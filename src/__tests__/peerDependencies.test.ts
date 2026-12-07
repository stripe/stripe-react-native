import packageJson from '../../package.json';

describe('peerDependencies', () => {
  it('declares the supported React Native and Expo floors', () => {
    expect(packageJson.peerDependencies['react-native']).toBe('>=0.87.0');
    expect(packageJson.peerDependencies.expo).toBe('>=58.0.0');
    expect(packageJson.peerDependenciesMeta.expo).toEqual({ optional: true });
  });
});
