const fs = require('fs');
const path = require('path');

module.exports = async () => {
  const { collectCoverageFromPatterns, readFloors } = await import(
    // eslint-disable-next-line import/no-relative-packages
    './tooling/test-harness/scripts/jest-coverage-lib.mjs'
  );
  const floors = readFloors(
    fs.readFileSync(
      path.join(__dirname, 'tooling/test-harness/coverage-floors.json'),
      'utf8'
    )
  );
  return {
    preset: '@react-native/jest-preset',
    setupFilesAfterEnv: ['<rootDir>/jest/setup.js'],
    modulePathIgnorePatterns: [
      '<rootDir>/example/node_modules',
      '<rootDir>/lib/',
      '<rootDir>/e2e',
    ],
    testPathIgnorePatterns: [
      '/node_modules/',
      '<rootDir>/packages/(?!core/|payments/|financial-connections/|connect/|issuing/)',
      '<rootDir>/tooling/',
      '<rootDir>/examples/',
    ],
    transformIgnorePatterns: [
      'node_modules/(?!(react-native|@react-native|react-native-webview)/)',
    ],
    moduleNameMapper: {
      '^.+/package\\.json$': '<rootDir>/package.json',
      '^@stripe/react-native-payments/(.*)$': '<rootDir>/packages/payments/$1',
      '^@stripe/react-native-financial-connections$':
        '<rootDir>/packages/financial-connections/src/index.ts',
      '^@stripe/react-native-financial-connections/(.*)$':
        '<rootDir>/packages/financial-connections/$1',
    },
    collectCoverage: true,
    coverageDirectory: '<rootDir>/coverage/jest',
    coverageReporters: ['json', 'json-summary', 'lcovonly'],
    collectCoverageFrom: collectCoverageFromPatterns(floors),
  };
};
