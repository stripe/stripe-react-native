import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { assertCoreEntryAgreement } from './core-declaration-agreement.mjs';

// Node consumers resolve package.json "main" (lib/commonjs), which exists only
// after `bob build`. Metro reads package.json "react-native" (src/index.ts).

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const coreDir = path.join(root, 'packages/core');

// The compiled core entry now loads the scoped client, which imports React Native.
// Node cannot evaluate React Native's Flow sources, so this guard stubs those modules.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react-native') {
    return {
      AppRegistry: { registerHeadlessTask() {} },
      NativeModules: {},
      Platform: { OS: 'ios' },
      TurboModuleRegistry: {
        getEnforcing() {
          return {};
        },
        get() {
          return null;
        },
      },
    };
  }
  if (request === 'react' || request === 'react/jsx-runtime') {
    return {
      createContext() {
        return {};
      },
      useContext() {
        return null;
      },
      useEffect() {},
      useMemo(fn) {
        return fn();
      },
      useRef(value) {
        return { current: value };
      },
      useState(value) {
        return [typeof value === 'function' ? value() : value, () => {}];
      },
      jsx() {
        return null;
      },
    };
  }
  return originalLoad.apply(this, arguments);
};
const pkg = JSON.parse(
  fs.readFileSync(path.join(coreDir, 'package.json'), 'utf8')
);
if (pkg.main !== 'lib/commonjs/index') {
  throw new Error(
    `@stripe/react-native-core main is ${pkg.main}, expected lib/commonjs/index`
  );
}
if (pkg['react-native'] !== 'src/index.ts') {
  throw new Error(
    `@stripe/react-native-core react-native is ${pkg['react-native']}, expected src/index.ts`
  );
}

const expected = path.join(coreDir, 'lib/commonjs/index.js');
if (!fs.existsSync(expected)) {
  throw new Error(
    'Node resolves lib/commonjs. Build @stripe/react-native-core with bob before this check.'
  );
}
const resolved = fs.realpathSync(
  require.resolve('@stripe/react-native-core', { paths: [root] })
);
if (resolved !== fs.realpathSync(expected)) {
  throw new Error(
    `@stripe/react-native-core resolved to ${resolved}, expected the compiled entry ${expected}`
  );
}

assertCoreEntryAgreement();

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

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    verbatimModuleSyntax: false,
  },
  fileName: threeDsPath,
}).outputText;

const loaded = [];
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  const filename = originalResolve.call(this, request, parent, isMain, options);
  if (
    filename.includes(
      `${path.sep}packages${path.sep}core${path.sep}src${path.sep}`
    )
  ) {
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

const expectedReal = fs.realpathSync(expected);
if (!loaded.map((file) => fs.realpathSync(file)).includes(expectedReal)) {
  throw new Error(
    `value import did not load the compiled core entry. loaded=${loaded.map((filename) => path.relative(root, filename)).join(', ')}`
  );
}
if (mod.exports.NavigationBarStyle?.black !== 1) {
  throw new Error(
    `NavigationBarStyle.black was ${mod.exports.NavigationBarStyle?.black}, expected 1`
  );
}

const core = require(expected);
for (const name of [
  'StripeError',
  'CanceledError',
  'FailedError',
  'TimeoutError',
  'UnknownError',
  'StripeWebUnsupportedError',
  'stripeErrorFromNative',
  'NavigationBarStyle',
]) {
  if (core[name] === undefined) {
    throw new Error(
      `compiled @stripe/react-native-core entry does not export ${name}`
    );
  }
}

console.log(`core entry: ${path.relative(root, resolved)}`);
console.log('core-entry-does-not-load-ts: PASS');
