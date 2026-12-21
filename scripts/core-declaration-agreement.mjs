import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

const indexReExport = [
  'export {',
  'CanceledError,',
  'FailedError,',
  'StripeError,',
  'stripeErrorFromNative,',
  'StripeWebUnsupportedError,',
  'TimeoutError,',
  'UnknownError,',
  "} from './errors';",
  "export * from './threeDSecure';",
].join(' ');

function canonicalThreeDSecure(source, asDeclaration) {
  const text = asDeclaration
    ? source.replaceAll('export enum ', 'export declare enum ')
    : source;
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .join('\n')
    .trim();
}

function canonicalIndex(source) {
  return source.replace(/\s+/g, ' ').trim();
}

function coreAgreementPaths(rootDir) {
  return {
    sourcePath: path.join(rootDir, 'packages/core/src/threeDSecure.ts'),
    declarationPath: path.join(
      rootDir,
      'packages/core/types/threeDSecure.d.ts'
    ),
    indexPath: path.join(rootDir, 'packages/core/src/index.ts'),
    typesIndexPath: path.join(rootDir, 'packages/core/types/index.d.ts'),
    errorsSourcePath: path.join(rootDir, 'packages/core/src/errors.ts'),
    errorsDeclarationPath: path.join(
      rootDir,
      'packages/core/types/errors.d.ts'
    ),
  };
}

function assertReExport(rootDir, filePath, source) {
  if (canonicalIndex(source) !== indexReExport) {
    throw new Error(
      `${path.relative(rootDir, filePath)} must re-export StripeError, CanceledError, FailedError, TimeoutError, UnknownError, StripeWebUnsupportedError, stripeErrorFromNative, and ./threeDSecure`
    );
  }
}

function canonicalDeclaration(text) {
  return text
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/=\s*\|/g, '=')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/,\s*\)/g, ')')
    .replace(/,\s*}/g, ' }')
    .replace(/;\s+/g, ';')
    .replace(/\{\s+/g, '{ ')
    .replace(/\s+\}/g, ' }')
    .trim();
}

function emitErrorsDeclaration(source) {
  const result = ts.transpileDeclaration(source, {
    compilerOptions: {
      declaration: true,
      emitDeclarationOnly: true,
      strict: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
    fileName: 'errors.ts',
  });
  if (result.diagnostics?.length) {
    throw new Error(
      `packages/core/src/errors.ts did not emit declarations: ${result.diagnostics
        .map((diagnostic) =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
        )
        .join('; ')}`
    );
  }
  return result.outputText;
}

function assertErrorsDeclarationAgreement(paths) {
  const source = fs.readFileSync(paths.errorsSourcePath, 'utf8');
  const declaration = fs.readFileSync(paths.errorsDeclarationPath, 'utf8');
  const emitted = emitErrorsDeclaration(source);
  if (canonicalDeclaration(emitted) !== canonicalDeclaration(declaration)) {
    throw new Error(
      'packages/core/types/errors.d.ts does not match packages/core/src/errors.ts'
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

export function assertCoreEntryAgreement(rootDir = root) {
  const paths = coreAgreementPaths(rootDir);
  const indexSource = fs.readFileSync(paths.indexPath, 'utf8');
  const typesIndex = fs.readFileSync(paths.typesIndexPath, 'utf8');
  assertReExport(rootDir, paths.indexPath, indexSource);
  assertReExport(rootDir, paths.typesIndexPath, typesIndex);
  assertErrorsDeclarationAgreement(paths);

  const source = fs.readFileSync(paths.sourcePath, 'utf8');
  const declaration = fs.readFileSync(paths.declarationPath, 'utf8');
  if (
    canonicalThreeDSecure(source, true) !==
    canonicalThreeDSecure(declaration, false)
  ) {
    throw new Error(
      `packages/core/types/threeDSecure.d.ts does not match packages/core/src/threeDSecure.ts (${firstCanonicalDifference(source, declaration)})`
    );
  }
}
