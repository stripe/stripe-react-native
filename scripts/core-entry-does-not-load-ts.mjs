import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import {
  assertCoreEntryAgreement,
  coreEntryPath,
} from './emit-core-entry.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const expected = coreEntryPath;
const resolved = require.resolve('@stripe/react-native-core', { paths: [root] });
if (resolved !== expected) {
  throw new Error(
    `@stripe/react-native-core resolved to ${path.relative(root, resolved)}, expected ${path.relative(root, expected)}`
  );
}

const threeDsPath = path.join(root, 'src/types/ThreeDSecure.ts');
const source = fs.readFileSync(threeDsPath, 'utf8');
const exportMatch = source.match(
  /export\s*\{([^}]*)\}\s*from\s*['"]@stripe\/react-native-core['"]/
);
if (!exportMatch) {
  throw new Error(
    'src/types/ThreeDSecure.ts must value-export from @stripe/react-native-core'
  );
}
const specifiers = exportMatch[1]
  .split(',')
  .map((part) => part.trim())
  .filter(Boolean);
if (!specifiers.includes('NavigationBarStyle')) {
  throw new Error(
    'NavigationBarStyle is an enum and must stay a value export from the root package'
  );
}

const members = assertCoreEntryAgreement();
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false,
  },
  fileName: 'ThreeDSecure.ts',
}).outputText;

const loaded = [];
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  const filename = originalResolve.call(this, request, parent, isMain, options);
  if (filename.includes(`${path.sep}packages${path.sep}core${path.sep}src${path.sep}`)) {
    throw new Error(
      `importing the root ThreeDSecure entry evaluated core TypeScript: ${path.relative(root, filename)}`
    );
  }
  if (filename.includes(`${path.sep}packages${path.sep}core${path.sep}`)) {
    loaded.push(filename);
  }
  return filename;
};

const mod = new Module(threeDsPath);
mod.filename = threeDsPath;
mod.paths = Module._nodeModulePaths(path.dirname(threeDsPath));
mod._compile(compiled, threeDsPath);

if (!loaded.includes(expected)) {
  throw new Error(
    `value import did not load the core JS entry. loaded=${loaded.map((filename) => path.relative(root, filename)).join(', ')}`
  );
}
for (const [name, value] of Object.entries(members)) {
  if (mod.exports.NavigationBarStyle?.[name] !== value) {
    throw new Error(
      `NavigationBarStyle.${name} was ${mod.exports.NavigationBarStyle?.[name]}, expected ${value}`
    );
  }
}
console.log(`core entry: ${path.relative(root, resolved)}`);
console.log('core-entry-does-not-load-ts: PASS');
