import path from 'path';
import * as ts from 'typescript';

const entry = path.resolve(__dirname, '../types/index.d.ts');

const EVENT_NAMES = [
  'accounts_selected',
  'cancel',
  'consent_acquired',
  'error',
  'flow_launched_in_browser',
  'institution_authorized',
  'institution_selected',
  'manual_entry_initiated',
  'open',
  'search_initiated',
  'success',
];

const EVENT_ERROR_CODES = [
  'account_numbers_unavailable',
  'accounts_unavailable',
  'authorization_failed',
  'failed_bot_detection',
  'institution_timeout',
  'institution_unavailable_planned',
  'institution_unavailable_unplanned',
  'no_debitable_account',
  'no_eligible_accounts',
  'session_expired',
  'unexpected_error',
  'web_browser_unavailable',
];

describe('public bank-linking types', () => {
  let checker: ts.TypeChecker;
  let publicExports: ts.Symbol[];

  beforeAll(() => {
    const packageRoot = path.resolve(__dirname, '..');
    const program = ts.createProgram({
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
    checker = program.getTypeChecker();
    const source = program.getSourceFile(entry);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!moduleSymbol) throw new Error(`no module symbol for ${entry}`);
    publicExports = checker.getExportsOfModule(moduleSymbol);
  });

  function exportedType(name: string): ts.Type {
    const symbol = publicExports.find((item) => item.getName() === name);
    if (!symbol) throw new Error(`missing export ${name}`);
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    return checker.getDeclaredTypeOfSymbol(target);
  }

  function resolve(typeName: string, propertyPath: string[]): ts.Type {
    let type = exportedType(typeName);
    for (const key of propertyPath) {
      type = checker.getNonNullableType(type);
      if (key === '[]') {
        const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
        if (!element) throw new Error(`${typeName} is not an array here`);
        type = element;
        continue;
      }
      const property = type.getProperty(key);
      if (!property) throw new Error(`${typeName} has no ${key}`);
      type = checker.getTypeOfSymbol(property);
    }
    return checker.getNonNullableType(type);
  }

  function literals(typeName: string, propertyPath: string[]): string[] {
    const type = resolve(typeName, propertyPath);
    const members = type.isUnion() ? type.types : [type];
    return members
      .map((member) =>
        member.isStringLiteral() ? member.value : checker.typeToString(member)
      )
      .sort();
  }

  it('types the event name as the event-name enum', () => {
    expect(literals('FinancialConnectionsEvent', ['name'])).toEqual(
      EVENT_NAMES
    );
    expect(
      checker.typeToString(resolve('FinancialConnectionsEvent', ['name']))
    ).toBe('FinancialConnectionsEventName');
  });

  it('types the event error code as the error-code enum', () => {
    expect(
      literals('FinancialConnectionsEvent', ['metadata', 'errorCode'])
    ).toEqual(EVENT_ERROR_CODES);
  });

  it.each([
    [['status'], ['active', 'disconnected', 'inactive', 'unparsable']],
    [['category'], ['cash', 'credit', 'investment', 'other', 'unparsable']],
    [
      ['subcategory'],
      [
        'checking',
        'creditCard',
        'lineOfCredit',
        'mortgage',
        'other',
        'savings',
        'unparsable',
      ],
    ],
    [
      ['permissions', '[]'],
      [
        'accountNumbers',
        'balances',
        'ownership',
        'paymentMethod',
        'transactions',
        'unparsable',
      ],
    ],
    [
      ['supportedPaymentMethodTypes', '[]'],
      ['link', 'unparsable', 'usBankAccount'],
    ],
    [
      ['balance', 'type'],
      ['cash', 'credit', 'unparsable'],
    ],
    [
      ['balanceRefresh', 'status'],
      ['failed', 'null', 'pending', 'succeeded', 'unparsable'],
    ],
  ])(
    'types Session accounts %j as the values native sends',
    (propertyPath, values) => {
      expect(literals('Session', ['accounts', '[]', ...propertyPath])).toEqual(
        values
      );
    }
  );

  it.each([[['current']], [['cash', 'available']], [['credit', 'used']]])(
    'types balance %j as amounts keyed by currency',
    (propertyPath) => {
      expect(checker.typeToString(resolve('Balance', propertyPath))).toBe(
        'Record<string, number>'
      );
    }
  );
});
