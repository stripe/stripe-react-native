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

const connectAndroidSourceDir =
  'native/android/src/main/java/com/reactnativestripesdk/connect';

const connectKeepRules: Array<{
  rule: string;
  members: string[];
  reflectedBy: string[];
}> = [
  {
    rule: '-keep class androidx.webkit.WebViewFeature',
    members: ['public static boolean isFeatureSupported(java.lang.String)'],
    reflectedBy: [
      'Class.forName("androidx.webkit.WebViewFeature")',
      'getMethod("isFeatureSupported", String::class.java)',
    ],
  },
  {
    rule: '-keep class androidx.webkit.WebViewCompat',
    members: [
      'public static void addWebMessageListener(...)',
      'public static void removeWebMessageListener(...)',
    ],
    reflectedBy: [
      'Class.forName("androidx.webkit.WebViewCompat")',
      '.getMethod("addWebMessageListener"',
      '.getMethod("removeWebMessageListener"',
    ],
  },
  {
    rule: '-keep interface androidx.webkit.WebViewCompat$WebMessageListener',
    members: ['*'],
    reflectedBy: [
      'Class.forName("androidx.webkit.WebViewCompat\\$WebMessageListener")',
      '"onPostMessage" ->',
    ],
  },
  {
    rule: '-keep class androidx.webkit.WebMessageCompat',
    members: ['public java.lang.String getData()'],
    reflectedBy: [
      'Class.forName("androidx.webkit.WebMessageCompat").getMethod("getData")',
    ],
  },
  {
    rule: '-keepclassmembers class com.reactnativecommunity.webview.RNCWebView',
    members: [
      'android.webkit.WebChromeClient mWebChromeClient',
      'public void onMessage(java.lang.String, java.lang.String)',
    ],
    reflectedBy: [
      'LIBRARY_CHROME_CLIENT_FIELD = "mWebChromeClient"',
      'getDeclaredField(LIBRARY_CHROME_CLIENT_FIELD)',
      'getMethod("onMessage", String::class.java, String::class.java)',
    ],
  },
];

function parseProguardRules(
  text: string
): Array<{ rule: string; members: string[] }> {
  const normalized = text
    .replace(/#.*$/gm, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\(\s*/g, '(')
    .replace(/\s*\)/g, ')')
    .trim();
  return Array.from(
    normalized.matchAll(/(-keep\w*[^{]*?)\s*(?:\{([^}]*)\}|(?=\s-)|$)/g),
    ([, rule, body]) => ({
      rule: rule!.trim(),
      members: (body ?? '')
        .split(';')
        .map((member) => member.trim())
        .filter(Boolean),
    })
  );
}

describe('@stripe/react-native-connect package boundary', () => {
  const manifest = JSON.parse(read('package.json')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, unknown>;
    files?: string[];
    codegenConfig?: {
      name?: string;
      type?: string;
      jsSrcsDir?: string;
    };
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
    expect(manifest.devDependencies).toEqual({
      'react-native-webview': 'catalog:',
    });
    expect(manifest.codegenConfig).toMatchObject({
      name: 'rnstripeconnect',
      type: 'all',
      jsSrcsDir: 'src/specs',
    });
    expect(manifest.private).toBeUndefined();
    expect(manifest.files).toEqual([
      'src',
      'types',
      '!types/react-test-renderer.d.ts',
      'plugin',
      'android',
      '!android/build',
      '!android/src/test*',
      '!android/src/test*/**',
      'ios',
      '!ios/build',
      '!ios/Tests',
      '!ios/**/Tests',
      'native',
      'app.plugin.js',
      'stripe-react-native-connect.podspec',
      'README.md',
      'LICENSE',
    ]);
    expect(
      fs.existsSync(
        path.join(packageRoot, 'stripe-react-native-connect.podspec')
      )
    ).toBe(true);
    const podspec = read('stripe-react-native-connect.podspec');
    expect(podspec).not.toContain('stripe-react-native-payments');
    expect(podspec).not.toContain("s.dependency 'Stripe");
  });

  it('ships its own consumer ProGuard rules for the reflected WebView members', () => {
    expect(manifest.files).toContain('android');
    expect(
      manifest.files?.filter((entry) => entry.startsWith('!android'))
    ).toEqual([
      '!android/build',
      '!android/src/test*',
      '!android/src/test*/**',
    ]);
    expect(read('android/build.gradle')).toMatch(
      /^\s*consumerProguardFiles\s+"proguard-rules\.pro"$/m
    );
    expect(parseProguardRules(read('android/proguard-rules.pro'))).toEqual(
      connectKeepRules.map(({ rule, members }) => ({ rule, members }))
    );
    const reflectingSource = [
      'ConnectInlineMessageFilter.kt',
      'ConnectInlineHostView.kt',
    ]
      .map((file) => read(path.join(connectAndroidSourceDir, file)))
      .join('\n');
    for (const { reflectedBy } of connectKeepRules) {
      for (const usage of reflectedBy) {
        expect(reflectingSource).toContain(usage);
      }
    }
    expect(
      fs.readFileSync(
        path.join(packageRoot, '..', '..', 'android', 'proguard-rules.txt'),
        'utf8'
      )
    ).not.toMatch(/androidx\.webkit|RNCWebView/);
  });

  it('does not reference the payments native SDK', () => {
    const source = sourceText();
    expect(source).not.toContain('@stripe/react-native-payments');
    expect(source).toContain(
      "TurboModuleRegistry.getEnforcing<Spec>('StripeConnect')"
    );
    expect(source).not.toContain("getEnforcing<Spec>('StripeSdk')");
    expect(source).not.toContain("getEnforcing<Spec>('StripePayments')");
    expect(source).not.toContain("getEnforcing<Spec>('StripeUnextracted')");
    expect(source).not.toContain('NativeStripeSdk');
    expect(source).not.toContain('installStripeClient');
    expect(source).not.toContain('codegenConfig');
    expect(source).not.toMatch(
      /^import\s+.*@stripe\/react-native-financial-connections/m
    );
    expect(source).toContain(
      "require('@stripe/react-native-financial-connections')"
    );
    expect(fs.existsSync(path.join(packageRoot, 'android'))).toBe(true);
    expect(fs.existsSync(path.join(packageRoot, 'ios'))).toBe(true);
    expect(fs.existsSync(path.join(packageRoot, 'native'))).toBe(true);
  });
});
