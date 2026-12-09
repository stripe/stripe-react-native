import fs from 'fs';
import path from 'path';

const packageRoot = path.join(__dirname, '..');

function read(relativePath: string): string {
  return fs.readFileSync(path.join(packageRoot, relativePath), 'utf8');
}

function sourceText(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx|js)$/.test(entry.name)) {
        files.push(fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(path.join(packageRoot, 'src'));
  walk(path.join(packageRoot, 'plugin'));
  return files.join('\n');
}

describe('@stripe/react-native-connect package boundary', () => {
  const manifest = JSON.parse(read('package.json')) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, unknown>;
    files?: string[];
    codegenConfig?: unknown;
    private?: boolean;
  };

  it('depends on core only and requires react-native-webview', () => {
    expect(manifest.dependencies).toEqual({
      '@stripe/react-native-core': '0.0.0',
    });
    expect(manifest.peerDependencies?.['react-native-webview']).toBe(
      '>=13.13.1'
    );
    expect(
      manifest.peerDependencies?.['@stripe/react-native-financial-connections']
    ).toBe('0.0.0');
    expect(manifest.peerDependenciesMeta).toEqual({
      '@stripe/react-native-financial-connections': { optional: true },
    });
    expect(JSON.parse(read('package.json'))).not.toHaveProperty(
      'devDependencies'
    );
    expect(manifest.codegenConfig).toBeUndefined();
    expect(manifest.private).toBeUndefined();
    expect(manifest.files).toEqual([
      'src',
      'types',
      'plugin',
      'app.plugin.js',
      'README.md',
    ]);
  });

  it('does not reference the payments native SDK', () => {
    const source = sourceText();
    expect(source).not.toContain('@stripe/react-native-payments');
    expect(source).not.toContain('TurboModuleRegistry.getEnforcing');
    expect(source).not.toContain('NativeStripeSdk');
    expect(source).not.toContain('installStripeClient');
    expect(source).not.toContain('codegenConfig');
    expect(source).not.toMatch(
      /^import\s+.*@stripe\/react-native-financial-connections/m
    );
    expect(source).toContain(
      "require('@stripe/react-native-financial-connections')"
    );
    expect(fs.existsSync(path.join(packageRoot, 'android'))).toBe(false);
    expect(fs.existsSync(path.join(packageRoot, 'ios'))).toBe(false);
  });
});
