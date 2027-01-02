import fs from 'fs';
import path from 'path';

const srcRoot = path.join(__dirname, '../src');
const importPattern =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]@stripe\/stripe-react-native(?:\/[^'"]*)?['"]/;

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const next = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(next);
    }
    return /\.(ts|tsx)$/.test(entry.name) ? [next] : [];
  });
}

describe('payments source', () => {
  it('does not import @stripe/stripe-react-native', () => {
    const hits = sourceFiles(srcRoot).filter((file) =>
      importPattern.test(fs.readFileSync(file, 'utf8'))
    );
    expect(hits).toEqual([]);
  });

  it('matches the import forms the old pattern missed', () => {
    expect(importPattern.test("import '@stripe/stripe-react-native'")).toBe(
      true
    );
    expect(importPattern.test("import('@stripe/stripe-react-native')")).toBe(
      true
    );
    expect(importPattern.test("from '@stripe/stripe-react-native/lib/x'")).toBe(
      true
    );
    expect(importPattern.test("from '@stripe/stripe-react-native'")).toBe(true);
  });
});
