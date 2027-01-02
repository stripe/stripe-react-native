import fs from 'fs';
import path from 'path';

const srcRoot = path.join(__dirname, '../src');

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
  it('does not name the StripeSdk module', () => {
    const hits = sourceFiles(srcRoot).filter((file) =>
      fs.readFileSync(file, 'utf8').includes('StripeSdk')
    );
    expect(hits).toEqual([]);
  });
});
