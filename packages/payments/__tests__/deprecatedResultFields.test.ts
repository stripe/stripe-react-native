import path from 'path';
import * as ts from 'typescript';

const entry = path.resolve(__dirname, '../types/index.d.ts');

function deprecatedText(
  program: ts.Program,
  typeName: 'PaymentIntent' | 'SetupIntent'
): string {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const moduleSymbol = source && checker.getSymbolAtLocation(source);
  if (!moduleSymbol) throw new Error(`no module symbol for ${entry}`);
  const exported = checker
    .getExportsOfModule(moduleSymbol)
    .find((symbol) => symbol.getName() === typeName);
  if (!exported) throw new Error(`missing export ${typeName}`);
  const namespace =
    exported.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(exported)
      : exported;
  const result = checker
    .getExportsOfModule(namespace)
    .find((symbol) => symbol.getName() === 'Result');
  if (!result) throw new Error(`${typeName}.Result was not resolved`);
  const property = checker
    .getDeclaredTypeOfSymbol(result)
    .getProperty('paymentMethodId');
  if (!property) throw new Error(`${typeName}.Result.paymentMethodId missing`);
  const tag = property
    .getJsDocTags(checker)
    .find((item) => item.name === 'deprecated');
  return (tag?.text ?? [])
    .map((part) => part.text)
    .join('')
    .trim();
}

describe('Result.paymentMethodId deprecation', () => {
  let program: ts.Program;

  beforeAll(() => {
    const packageRoot = path.resolve(__dirname, '..');
    program = ts.createProgram({
      rootNames: [entry],
      options: ts.parseJsonConfigFileContent(
        ts.readConfigFile(
          path.join(packageRoot, 'tsconfig.json'),
          ts.sys.readFile
        ).config,
        ts.sys,
        packageRoot
      ).options,
    });
  });

  it.each(['PaymentIntent', 'SetupIntent'] as const)(
    '%s.Result.paymentMethodId is deprecated',
    (typeName) => {
      expect(deprecatedText(program, typeName)).toBe(
        'Use paymentMethod.id instead.'
      );
    }
  );
});
