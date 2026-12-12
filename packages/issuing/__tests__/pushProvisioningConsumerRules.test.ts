import fs from 'fs';
import path from 'path';

const packageRoot = path.join(__dirname, '..');
const mainSources = path.join(packageRoot, 'android/src/main/java');
const OPTIONAL_PACKAGES = [
  'com.google.android.gms.tapandpay.',
  'com.stripe.android.pushProvisioning.',
];

function kotlinSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return kotlinSources(full);
    }
    return entry.name.endsWith('.kt') ? [fs.readFileSync(full, 'utf8')] : [];
  });
}

function optionalClassesNamedBySources(): string[] {
  const names = new Set<string>();
  for (const source of kotlinSources(mainSources)) {
    const literals = [...source.matchAll(/"([\w.\\$]+)"/g)].map((match) =>
      match[1]!.replace(/\\\$/g, '$')
    );
    const imports = [...source.matchAll(/^import ([\w.]+)$/gm)].map(
      (match) => match[1]!
    );
    for (const name of [...literals, ...imports]) {
      if (OPTIONAL_PACKAGES.some((prefix) => name.startsWith(prefix))) {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}

function consumerRuleFiles(): string[] {
  const gradle = fs.readFileSync(
    path.join(packageRoot, 'android/build.gradle'),
    'utf8'
  );
  return [...gradle.matchAll(/consumerProguardFiles\s+(.+)/g)].flatMap(
    (match) =>
      [...match[1]!.matchAll(/"([^"]+)"/g)].map((file) => `android/${file[1]}`)
  );
}

function classPattern(pattern: string): RegExp {
  const source = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((piece) => piece.replace(/[.$?+^()[\]{}|\\]/g, '\\$&'))
        .join('[^.]*')
    )
    .join('.*');
  return new RegExp(`^${source}$`);
}

function rulePatterns(rules: string, directive: string): RegExp[] {
  const pattern = new RegExp(
    `^${directive}\\s+(?:class\\s+)?([\\w.*$]+)`,
    'gm'
  );
  return [...rules.matchAll(pattern)].map((match) => classPattern(match[1]!));
}

// Reflection reaches any public method, constructor, or field by name, so a
// keep rule must cover every public member, not a listed subset.
function publicMemberKeepPatterns(rules: string): RegExp[] {
  const pattern =
    /^-keepclassmembers\s+(?:class\s+)?([\w.*$]+)\s*\{([^}]*)\}/gm;
  return [...rules.matchAll(pattern)]
    .filter((match) =>
      match[2]!
        .split(';')
        .map((member) => member.replace(/\s+/g, ' ').trim())
        .some((member) => member === 'public *' || member === '*')
    )
    .map((match) => classPattern(match[1]!));
}

describe('push provisioning consumer rules', () => {
  const files = consumerRuleFiles();
  const rules = files
    .map((file) => fs.readFileSync(path.join(packageRoot, file), 'utf8'))
    .join('\n');
  const classes = optionalClassesNamedBySources();

  it('ships every consumer rule file that Gradle applies', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(manifest.files).toContain(file);
    }
  });

  it('keeps the members of every optional SDK class the module names', () => {
    expect(classes).toContain(
      'com.google.android.gms.tapandpay.issuer.view.ProvisionButton'
    );
    expect(classes).toContain(
      'com.stripe.android.pushProvisioning.PushProvisioningActivityStarter'
    );
    const keep = publicMemberKeepPatterns(rules);
    const unkept = classes.filter(
      (name) => !keep.some((pattern) => pattern.test(name))
    );
    expect(unkept).toEqual([]);
  });

  it('lets an app without the optional SDKs build', () => {
    const dontwarn = rulePatterns(rules, '-dontwarn');
    const warned = classes.filter(
      (name) => !dontwarn.some((pattern) => pattern.test(name))
    );
    expect(warned).toEqual([]);
  });
});
