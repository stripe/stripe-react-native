import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

export const coreEntryPath = path.join(root, 'packages/core/entry/index.js');
export const coreEntrySourcePath = path.join(
  root,
  'packages/core/src/threeDSecure.ts'
);
export const coreEntryDeclarationPath = path.join(
  root,
  'packages/core/types/threeDSecure.d.ts'
);
export const coreEntryIndexPath = path.join(root, 'packages/core/src/index.ts');
export const coreTypesIndexPath = path.join(root, 'packages/core/types/index.d.ts');

const indexReExport = "export * from './threeDSecure';";

export function canonicalThreeDSecure(source, asDeclaration) {
  const text = asDeclaration
    ? source.replaceAll('export enum ', 'export declare enum ')
    : source;
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .join('\n')
    .trim();
}

export function readNavigationBarStyle(source) {
  const match = source.match(
    /export\s+enum\s+NavigationBarStyle\s*\{([^}]*)\}/
  );
  if (!match) {
    throw new Error(
      'packages/core/src/threeDSecure.ts is missing enum NavigationBarStyle'
    );
  }

  const members = {};
  const pair = /([A-Za-z_$][\w$]*)\s*=\s*(-?\d+)/g;
  let found;
  while ((found = pair.exec(match[1])) !== null) {
    const name = found[1];
    if (Object.prototype.hasOwnProperty.call(members, name)) {
      throw new Error(`NavigationBarStyle.${name} is declared twice`);
    }
    members[name] = Number(found[2]);
  }
  if (Object.keys(members).length === 0) {
    throw new Error('NavigationBarStyle has no numeric members');
  }
  return members;
}

export function emitCoreEntry(source) {
  const emitted = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      isolatedModules: true,
      module: ts.ModuleKind.CommonJS,
      strict: true,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: 'threeDSecure.ts',
  }).outputText;
  if (!emitted.includes('exports.NavigationBarStyle')) {
    throw new Error('tsc emit of NavigationBarStyle did not export the enum');
  }
  return emitted.endsWith('\n') ? emitted : `${emitted}\n`;
}

function assertReExport(filePath, source) {
  if (source.trim() !== indexReExport) {
    throw new Error(
      `${path.relative(root, filePath)} must re-export ./threeDSecure and nothing else`
    );
  }
}

function firstCanonicalDifference(source, declaration) {
  const sourceLines = canonicalThreeDSecure(source, true).split('\n');
  const declarationLines = canonicalThreeDSecure(declaration, false).split('\n');
  const count = Math.max(sourceLines.length, declarationLines.length);
  for (let index = 0; index < count; index += 1) {
    if (sourceLines[index] !== declarationLines[index]) {
      return `line ${index + 1}: source ${JSON.stringify(sourceLines[index] ?? '')}, declaration ${JSON.stringify(declarationLines[index] ?? '')}`;
    }
  }
  return 'the canonical texts differ';
}

export function assertCoreEntryAgreement() {
  const indexSource = fs.readFileSync(coreEntryIndexPath, 'utf8');
  const typesIndex = fs.readFileSync(coreTypesIndexPath, 'utf8');
  assertReExport(coreEntryIndexPath, indexSource);
  assertReExport(coreTypesIndexPath, typesIndex);

  const source = fs.readFileSync(coreEntrySourcePath, 'utf8');
  const declaration = fs.readFileSync(coreEntryDeclarationPath, 'utf8');
  if (
    canonicalThreeDSecure(source, true) !==
    canonicalThreeDSecure(declaration, false)
  ) {
    throw new Error(
      `packages/core/types/threeDSecure.d.ts does not match packages/core/src/threeDSecure.ts (${firstCanonicalDifference(source, declaration)})`
    );
  }

  const fromSource = readNavigationBarStyle(source);

  const committed = fs.readFileSync(coreEntryPath, 'utf8');
  const emitted = emitCoreEntry(source);
  if (committed !== emitted) {
    throw new Error(
      'packages/core/entry/index.js is not the tsc emit of packages/core/src/threeDSecure.ts'
    );
  }
  return fromSource;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  const source = fs.readFileSync(coreEntrySourcePath, 'utf8');
  fs.mkdirSync(path.dirname(coreEntryPath), { recursive: true });
  fs.writeFileSync(coreEntryPath, emitCoreEntry(source));
  assertCoreEntryAgreement();
}
