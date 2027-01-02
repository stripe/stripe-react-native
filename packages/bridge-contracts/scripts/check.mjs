#!/usr/bin/env node
// Static checks for the bridge contract fixtures: the method inventory and
// the iOS/Android assertion-key diff. Package spec paths live in wiring.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fixturesDir,
  listFixtureFiles,
  packageDir,
  readJson,
  readUntypedBoundaries,
  repoRoot,
} from './lib.mjs';

export function loadParsedFixtures(dir = fixturesDir) {
  const bridgeDir = path.join(repoRoot, 'packages/bridge-contracts');
  const inventory = readJson(path.join(bridgeDir, 'inventory.json'));
  const fixtures = [];
  for (const file of listFixtureFiles(dir)) {
    const where = path.relative(repoRoot, file);
    const family = path.basename(path.dirname(file));
    try {
      fixtures.push({ file, where, family, fixture: readJson(file) });
    } catch (error) {
      fixtures.push({
        file,
        where,
        family,
        fixture: null,
        parseError: error.message,
      });
    }
  }
  return { inventory, fixtures };
}

export function runBridgeFixtureChecks(
  parsed,
  { families, fixturesRoot = fixturesDir } = {}
) {
  const errors = [];
  const fail = (where, message) => errors.push(`${where}: ${message}`);
  const allowed = Array.isArray(families) ? new Set(families) : null;
  const scopedFixtures = allowed
    ? parsed.fixtures.filter((item) => allowed.has(item.family))
    : parsed.fixtures;

  const { entries, paramNames } = readUntypedBoundaries();
  const inventory = parsed.inventory;
  const required = new Map(entries.map((entry) => [entry.id, entry]));

  const PLATFORMS = ['ios', 'android'];
  const ALLOWED_KEYS = new Set([
    'method',
    'description',
    'platforms',
    'input',
    'expect',
    'platformOnly',
    'parityGaps',
  ]);

  const fixtures = [];
  for (const item of scopedFixtures) {
    const kept = checkFixtureItem(
      item,
      { inventory, paramNames, ALLOWED_KEYS, PLATFORMS },
      fail
    );
    if (kept) fixtures.push(kept);
  }

  const reconciliation = reconcileInventory(
    inventory,
    required,
    fixtures,
    allowed
  );
  for (const problem of reconciliation.problems)
    fail('inventory.json', problem);

  const parityListFile = path.join(packageDir, 'PARITY-GAPS.md');
  checkParityGapList(
    fixtures,
    fs.readFileSync(parityListFile, 'utf8'),
    fail,
    path.relative(repoRoot, parityListFile),
    allowed,
    fixturesRoot
  );
  checkInventoryCanary(fail);
  checkUntypedBoundaryCanary(fail);
  checkParityGapCanary(fail);
  checkFixtureShapeCanary(fail);

  const byFamily = {};
  for (const item of fixtures) {
    byFamily[item.family] = (byFamily[item.family] ?? 0) + 1;
  }
  const familyOrder = [
    ...new Set(Object.values(inventory).map((e) => e.family)),
  ].filter((family) => !allowed || allowed.has(family));
  console.log('Bridge contract fixtures');
  for (const family of familyOrder) {
    const ids = Object.keys(inventory).filter(
      (id) => inventory[id].family === family
    );
    const done = ids.filter((id) => reconciliation.coveredBy.has(id)).length;
    console.log(
      `  ${family.padEnd(22)} ${String(byFamily[family] ?? 0).padStart(3)} fixtures, ` +
        `${done}/${ids.length} entries pinned`
    );
  }
  console.log(
    `  ${required.size} untyped bridge entries; ` +
      `${[...required.keys()].filter((id) => reconciliation.coveredBy.has(id)).length} with fixtures, ${reconciliation.pending.length} pending`
  );
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):`);
    for (const error of errors) console.error(`  - ${error}`);
    return 1;
  }
  return 0;
}

function checkFixtureItem(item, ctx, fail) {
  const { inventory, paramNames, ALLOWED_KEYS, PLATFORMS } = ctx;
  if (item.parseError) {
    fail(item.where, `invalid JSON: ${item.parseError}`);
    return null;
  }
  const { file, where, family, fixture } = item;
  const base = path.basename(file, '.json');
  const kept = { file, where, family, fixture };

  for (const key of Object.keys(fixture)) {
    if (!ALLOWED_KEYS.has(key)) fail(where, `unknown top-level key "${key}"`);
  }
  const { method, input, expect } = fixture;
  if (typeof method !== 'string') {
    fail(where, '"method" must be a string');
    return kept;
  }
  const entryId = method;
  const shortName = method
    .replace(/^component:/, '')
    .split('.')
    .pop();
  if (!base.startsWith(`${shortName}.`)) {
    fail(where, `file name must be <method>.<case>.json for ${method}`);
  }
  if (!paramNames[entryId]) {
    fail(where, `unknown method ${method}`);
  } else if (inventory[entryId] && inventory[entryId].family !== family) {
    fail(
      where,
      `${method} belongs to family "${inventory[entryId].family}", not "${family}"`
    );
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail(where, '"input" must be an object keyed by parameter name');
  } else if (paramNames[entryId]) {
    const names = paramNames[entryId];
    for (const key of Object.keys(input)) {
      if (!names.includes(key)) {
        fail(where, `input "${key}" is not a parameter of ${method}`);
      }
    }
    const order = Object.keys(input).map((key) => names.indexOf(key));
    if (order.some((value, index) => index > 0 && value < order[index - 1])) {
      fail(
        where,
        `input keys must follow the spec order (${names.join(', ')})`
      );
    }
  }
  const platforms = fixture.platforms ?? PLATFORMS;
  if (
    !Array.isArray(platforms) ||
    platforms.length === 0 ||
    platforms.some((p) => !PLATFORMS.includes(p))
  ) {
    fail(where, '"platforms" must be a non-empty subset of ["ios", "android"]');
    return kept;
  }
  if (!expect || typeof expect !== 'object') {
    fail(where, '"expect" must be an object with ios, android, and shared');
    return kept;
  }
  for (const key of Object.keys(expect)) {
    if (![...PLATFORMS, 'shared'].includes(key)) {
      fail(where, `unknown expect block "${key}"`);
    }
  }
  const shared = expect.shared ?? {};
  const ios = expect.ios ?? {};
  const android = expect.android ?? {};
  const blocks = { ios, android };
  for (const platform of PLATFORMS) {
    if (!platforms.includes(platform) && Object.keys(blocks[platform]).length) {
      fail(
        where,
        `expect.${platform} is set but the fixture skips ${platform}`
      );
    }
  }
  const entryPlatforms = inventory[entryId]?.platforms ?? PLATFORMS;
  for (const platform of platforms) {
    if (!entryPlatforms.includes(platform)) {
      fail(where, `${method} exists only on ${entryPlatforms.join(' and ')}`);
    }
  }
  if (platforms.length === 1 && entryPlatforms.length === 2) {
    const gaps = fixture.parityGaps ?? {};
    for (const key of Object.keys(blocks[platforms[0]])) {
      if (!(key in gaps)) {
        fail(
          where,
          `"${key}" is pinned only on ${platforms[0]}, but ${method} exists on both platforms; ` +
            'document it in parityGaps, or mark the entry single-platform in inventory.json'
        );
      }
    }
    for (const key of Object.keys(gaps)) {
      if (!(key in blocks[platforms[0]])) {
        fail(where, `parityGaps["${key}"] is not an assertion key`);
      }
    }
  }
  const allKeys = [
    ...Object.keys(shared),
    ...Object.keys(ios),
    ...Object.keys(android),
  ];
  if (allKeys.length === 0) fail(where, 'the fixture asserts nothing');

  const platformOnly = fixture.platformOnly ?? {};
  const parityGaps = fixture.parityGaps ?? {};
  const documented = new Set();
  if (platforms.length === 2) {
    for (const key of Object.keys(shared)) {
      if (key in ios || key in android) {
        fail(where, `"${key}" is in shared and in a platform block`);
      }
    }
    for (const key of new Set([...Object.keys(ios), ...Object.keys(android)])) {
      const inBoth = key in ios && key in android;
      if (inBoth) {
        if (!(key in parityGaps)) {
          fail(
            where,
            `"${key}" differs between iOS and Android; move it to shared or document it in parityGaps`
          );
        }
      } else if (!(key in platformOnly) && !(key in parityGaps)) {
        fail(
          where,
          `"${key}" is asserted only on ${key in ios ? 'iOS' : 'Android'}; ` +
            'assert it in shared, or document it in platformOnly or parityGaps'
        );
      }
      documented.add(key);
    }
  } else if (Object.keys(shared).length) {
    fail(where, 'a single-platform fixture has no shared block');
  }
  for (const [name, map] of [
    ['platformOnly', platformOnly],
    ['parityGaps', parityGaps],
  ]) {
    for (const [key, reason] of Object.entries(map)) {
      if (typeof reason !== 'string' || reason.trim().length < 10) {
        fail(where, `${name}["${key}"] needs a reason`);
      }
      if (platforms.length === 2 && !documented.has(key)) {
        fail(where, `${name}["${key}"] is not a platform-only assertion key`);
      }
    }
  }
  if (platforms.length === 1 && !fixture.description) {
    fail(where, 'a single-platform fixture needs a description saying why');
  }
  return kept;
}

/**
 * Inventory rows must match the untyped boundaries and the fixtures that pin
 * them. Returns the problems instead of recording them, so a canary can run
 * the same checks on synthetic input.
 */
function reconcileInventory(
  inventoryEntries,
  boundaries,
  fixtureItems,
  allowed = null
) {
  const problems = [];
  for (const id of boundaries.keys()) {
    if (!inventoryEntries[id]) {
      problems.push(
        `${id} has an untyped bridge value in src/specs but no inventory entry`
      );
    }
  }
  for (const id of Object.keys(inventoryEntries)) {
    if (!boundaries.has(id)) {
      problems.push(
        `${id} is listed but src/specs has no untyped value for it`
      );
    }
  }

  const coveredBy = new Map();
  const addCover = (id, item) => {
    if (!coveredBy.has(id)) coveredBy.set(id, []);
    coveredBy.get(id).push(item);
  };
  for (const item of fixtureItems) {
    const { method, expect = {} } = item.fixture;
    addCover(method, item);
    const keys = [
      ...Object.keys(expect.shared ?? {}),
      ...Object.keys(expect.ios ?? {}),
      ...Object.keys(expect.android ?? {}),
    ];
    if (keys.some((key) => key === 'result' || key.startsWith('result.'))) {
      addCover(`${method}#result`, item);
    }
  }
  const pending = [];
  for (const [id, entry] of Object.entries(inventoryEntries)) {
    if (allowed && !allowed.has(entry.family)) continue;
    const has = coveredBy.has(id);
    if (entry.pending && has) {
      problems.push(`${id} has fixtures; remove its "pending" note`);
    } else if (!entry.pending && !has) {
      problems.push(`${id} has no fixture`);
    }
    if (entry.pending) pending.push(id);
    if (['param', 'component'].includes(boundaries.get(id)?.kind) && has) {
      for (const param of boundaries.get(id).params) {
        if (
          !coveredBy
            .get(id)
            .some(
              (f) =>
                f.fixture.method === id &&
                f.fixture.input?.[param] !== undefined
            )
        ) {
          problems.push(`${id}: no fixture passes the untyped "${param}"`);
        }
      }
    }
  }
  return { problems, coveredBy, pending };
}

/**
 * Every parityGaps entry starts with an id from PARITY-GAPS.md, and each row
 * there lists exactly the fixtures that use its id.
 */
function checkParityGapList(
  items,
  listText,
  report,
  where,
  allowed = null,
  fixturesRoot = fixturesDir
) {
  const rows = new Map();
  for (const line of listText.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (!/^[GD]\d+$/.test(cells[1] ?? '')) continue;
    const listed = [...(cells[6] ?? '').matchAll(/`([^`]+\.json)`/g)].map(
      (match) => match[1]
    );
    rows.set(cells[1], new Set(listed));
  }
  const used = new Map();
  for (const item of items) {
    const name = path.relative(fixturesRoot, item.file);
    for (const [key, reason] of Object.entries(item.fixture.parityGaps ?? {})) {
      const id = /^([GD]\d+): /.exec(reason)?.[1];
      if (!id) {
        report(
          item.where,
          `parityGaps["${key}"] must start with an id from ${where}, like "G3: "`
        );
      } else if (!rows.has(id)) {
        report(
          item.where,
          `parityGaps["${key}"] uses ${id}, which ${where} does not list`
        );
      } else {
        if (!used.has(id)) used.set(id, new Set());
        used.get(id).add(name);
      }
    }
  }
  const inScope = (name) =>
    !allowed || allowed.has(String(name).split(/[/\\]/)[0]);
  for (const [id, listed] of rows) {
    const listedScoped = new Set([...listed].filter(inScope));
    const actualScoped = new Set([...(used.get(id) ?? [])].filter(inScope));
    if (allowed && listedScoped.size === 0 && actualScoped.size === 0) continue;
    if (actualScoped.size === 0)
      report(where, `${id} is used by no fixture; remove the row`);
    for (const name of listedScoped) {
      if (!actualScoped.has(name))
        report(where, `${id} lists ${name}, which does not use ${id}`);
    }
    for (const name of actualScoped) {
      if (!listed.has(name))
        report(where, `${id} does not list ${name}, which uses ${id}`);
    }
  }
}

function requireProblem(problems, snippet, canary, fail) {
  if (!problems.some((problem) => problem.includes(snippet))) {
    fail(
      'scripts/check.mjs',
      `${canary}: the canary for ${snippet} was not reported`
    );
  }
}

/**
 * Fails unless inventory reconciliation reports a missing boundary, an entry
 * that is not a boundary, a pending entry that already has a fixture, a
 * non-pending entry with no fixture, and an untyped parameter no fixture
 * passes.
 */
function checkInventoryCanary(fail) {
  const boundaries = new Map([
    ['StripeSdk.canaryMissing', { kind: 'param', params: ['params'] }],
    ['StripeSdk.canaryPending', { kind: 'param', params: ['info'] }],
    ['StripeSdk.canaryParam', { kind: 'param', params: ['payload'] }],
    ['StripeSdk.canaryNoFixture', { kind: 'param', params: ['params'] }],
  ]);
  const inventoryEntries = {
    'StripeSdk.canaryPending': { family: 'canary', pending: 'synthetic' },
    'StripeSdk.canaryParam': { family: 'canary' },
    'StripeSdk.canaryExtra': { family: 'canary' },
    'StripeSdk.canaryNoFixture': { family: 'canary' },
  };
  const fixtureItems = [
    {
      fixture: {
        method: 'StripeSdk.canaryPending',
        input: { info: { email: 'jenny@example.com' } },
        expect: { shared: { result: true } },
      },
    },
    {
      fixture: {
        method: 'StripeSdk.canaryParam',
        input: {},
        expect: { shared: { result: true } },
      },
    },
  ];
  const { problems } = reconcileInventory(
    inventoryEntries,
    boundaries,
    fixtureItems
  );
  requireProblem(
    problems,
    'StripeSdk.canaryMissing has an untyped bridge value in src/specs but no inventory entry',
    'inventory reconciliation',
    fail
  );
  requireProblem(
    problems,
    'StripeSdk.canaryExtra is listed but src/specs has no untyped value for it',
    'inventory reconciliation',
    fail
  );
  requireProblem(
    problems,
    'StripeSdk.canaryPending has fixtures; remove its "pending" note',
    'inventory reconciliation',
    fail
  );
  requireProblem(
    problems,
    'StripeSdk.canaryParam: no fixture passes the untyped "payload"',
    'inventory reconciliation',
    fail
  );
  requireProblem(
    problems,
    'StripeSdk.canaryNoFixture has no fixture',
    'inventory reconciliation',
    fail
  );
}

/**
 * Fails unless discovery reports a synthetic UnsafeObject parameter, its
 * result, an Object parameter, a parameter typed only through an alias, and
 * an UnsafeMixed component prop.
 */
function checkUntypedBoundaryCanary(fail) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-boundary-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'NativeStripeSdkModule.ts'),
      [
        "import type { TurboModule } from 'react-native';",
        "import { TurboModuleRegistry } from 'react-native';",
        'type CanaryPayload = UnsafeObject;',
        'export interface Spec extends TurboModule {',
        '  canaryProbe(params: UnsafeObject): Promise<UnsafeObject>;',
        '  canaryPlain(value: Object): void;',
        '  canaryAlias(params: CanaryPayload): void;',
        '}',
        "export default TurboModuleRegistry.getEnforcing<Spec>('StripeSdk');",
        '',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(dir, 'NativeCanaryView.ts'),
      [
        "import codegenNativeComponent from 'react-native/Libraries/Utilities/codegenNativeComponent';",
        'export interface NativeProps {',
        '  cardStyle: UnsafeMixed;',
        '}',
        "export default codegenNativeComponent<NativeProps>('CanaryView');",
        '',
      ].join('\n')
    );
    const discovered = readUntypedBoundaries(dir);
    const byId = new Map(discovered.entries.map((entry) => [entry.id, entry]));
    const probe = byId.get('StripeSdk.canaryProbe');
    if (probe?.kind !== 'param' || !probe.params?.includes('params')) {
      fail(
        'scripts/check.mjs',
        'untyped boundaries: the canary UnsafeObject parameter was not reported'
      );
    }
    if (byId.get('StripeSdk.canaryProbe#result')?.kind !== 'result') {
      fail(
        'scripts/check.mjs',
        'untyped boundaries: the canary UnsafeObject result was not reported'
      );
    }
    const plain = byId.get('StripeSdk.canaryPlain');
    if (plain?.kind !== 'param' || !plain.params?.includes('value')) {
      fail(
        'scripts/check.mjs',
        'untyped boundaries: the canary Object parameter was not reported'
      );
    }
    const alias = byId.get('StripeSdk.canaryAlias');
    if (alias?.kind !== 'param' || !alias.params?.includes('params')) {
      fail(
        'scripts/check.mjs',
        'untyped boundaries: the canary aliased parameter was not reported'
      );
    }
    const view = byId.get('component:CanaryView');
    if (view?.kind !== 'component' || !view.params?.includes('cardStyle')) {
      fail(
        'scripts/check.mjs',
        'untyped boundaries: the canary UnsafeMixed prop was not reported'
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Fails unless the parity-gap list reports a missing id, an unknown id, an
 * unused row, a listed fixture that does not use the id, and a fixture the
 * row omits.
 */
function checkParityGapCanary(fail) {
  const where = 'PARITY-GAPS.md';
  const listText = [
    '| Id | Kind | Method | iOS | Android | Fixtures |',
    '| G1 | decision | StripeSdk.canary | one | two | `canary/listed.json` `canary/absent.json` |',
    '| G2 | decision | StripeSdk.canary | one | two | |',
    '| D3 | by design | StripeSdk.canary | one | two | `canary/matched.json` |',
    '',
  ].join('\n');
  const gap = (name, reason) => ({
    file: path.join(fixturesDir, name),
    where: name,
    fixture: { parityGaps: { key: reason } },
  });
  const problems = [];
  checkParityGapList(
    [
      gap('canary/listed.json', 'G1: synthetic listed fixture'),
      gap('canary/extra.json', 'G1: synthetic fixture the row omits'),
      gap('canary/unknown.json', 'G9: synthetic id missing from the table'),
      gap('canary/bare.json', 'synthetic reason with no gap id'),
      gap('canary/matched.json', 'D3: synthetic row that matches'),
    ],
    listText,
    (_where, message) => problems.push(message),
    where
  );
  requireProblem(
    problems,
    'parityGaps["key"] must start with an id from PARITY-GAPS.md',
    'parity gaps',
    fail
  );
  requireProblem(
    problems,
    'parityGaps["key"] uses G9, which PARITY-GAPS.md does not list',
    'parity gaps',
    fail
  );
  requireProblem(
    problems,
    'G2 is used by no fixture; remove the row',
    'parity gaps',
    fail
  );
  requireProblem(
    problems,
    'G1 lists canary/absent.json, which does not use G1',
    'parity gaps',
    fail
  );
  requireProblem(
    problems,
    'G1 does not list canary/extra.json, which uses G1',
    'parity gaps',
    fail
  );
  if (problems.some((problem) => problem.includes('canary/matched.json'))) {
    fail(
      'scripts/check.mjs',
      'parity gaps: the canary reported the fixture that matches its row'
    );
  }
}

/**
 * Fails unless fixture-shape checks report each reject path on a synthetic
 * fixture: unknown keys, spec-order inputs, and a single-platform fixture
 * with no description, plus the other fail() branches in checkFixtureItem.
 */
function checkFixtureShapeCanary(fail) {
  const { inventory } = loadParsedFixtures();
  const { paramNames } = readUntypedBoundaries();
  const ctx = {
    inventory,
    paramNames,
    ALLOWED_KEYS: new Set([
      'method',
      'description',
      'platforms',
      'input',
      'expect',
      'platformOnly',
      'parityGaps',
    ]),
    PLATFORMS: ['ios', 'android'],
  };
  const item = (name, fixture, extra = {}) => ({
    file: path.join(fixturesDir, name),
    where: name,
    family: name.split('/')[0],
    fixture,
    ...extra,
  });
  const problems = [];
  const report = (_where, message) => problems.push(message);
  const run = (entry) => checkFixtureItem(entry, ctx, report);

  run(
    item('core/canary.invalid.json', null, {
      parseError: 'Unexpected token',
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.unknown-key.json', {
      method: 'StripePayments.createPaymentMethod',
      covers: {},
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.method-type.json', {
      method: 1,
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/wrong-name.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('core/notARealMethod.unknown.json', {
      method: 'StripeSdk.notARealMethod',
      input: {},
      expect: { shared: { result: true } },
    })
  );
  run(
    item('core/createPaymentMethod.wrong-family.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.bad-input.json', {
      method: 'StripePayments.createPaymentMethod',
      input: [],
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.extra-param.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {}, extra: true },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.bad-order.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { options: {}, params: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.bad-platforms.json', {
      method: 'StripePayments.createPaymentMethod',
      platforms: ['web'],
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.bad-expect.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: null,
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.unknown-expect.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: { result: true }, web: { result: true } },
    })
  );
  run(
    item('core/initialise.skipped-platform.json', {
      method: 'OnrampSdk.initialise',
      description: 'Android-only canary fixture for a skipped platform block.',
      platforms: ['android'],
      input: { params: {} },
      expect: { android: { result: true }, ios: { result: true } },
    })
  );
  run(
    item('core/initialise.wrong-platform.json', {
      method: 'OnrampSdk.initialise',
      description: 'Onramp initialise exists only on Android.',
      platforms: ['ios'],
      input: { params: {} },
      expect: { ios: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.undocumented-ios.json', {
      method: 'StripePayments.createPaymentMethod',
      description: 'iOS-only pin without a parityGaps row.',
      platforms: ['ios'],
      input: { params: {}, options: {} },
      expect: { ios: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.extra-gap.json', {
      method: 'StripePayments.createPaymentMethod',
      description: 'parityGaps names a key the fixture does not assert.',
      platforms: ['ios'],
      input: { params: {}, options: {} },
      expect: { ios: { result: true } },
      parityGaps: {
        result: 'G1: synthetic documented assertion',
        missing: 'G1: synthetic unused parityGaps key',
      },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.empty-expect.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: {} },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.shared-and-ios.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: { result: true }, ios: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.platform-diff.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { ios: { result: true }, android: { result: false } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.ios-only-key.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: {
        shared: { 'result.id': 'pm' },
        ios: { result: true },
        android: { 'result.id': 'pm' },
      },
    })
  );
  run(
    item('core/initialise.shared-on-android.json', {
      method: 'OnrampSdk.initialise',
      description: 'A single-platform fixture cannot use expect.shared.',
      platforms: ['android'],
      input: { params: {} },
      expect: { shared: { result: true }, android: { result: true } },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.short-reason.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { ios: { result: true }, android: { result: false } },
      parityGaps: { result: 'short' },
    })
  );
  run(
    item('payments-confirm/createPaymentMethod.unused-only.json', {
      method: 'StripePayments.createPaymentMethod',
      input: { params: {}, options: {} },
      expect: { shared: { result: true } },
      platformOnly: {
        missing: 'This key is not a platform-only assertion.',
      },
    })
  );
  run(
    item('core/initialise.no-description.json', {
      method: 'OnrampSdk.initialise',
      platforms: ['android'],
      input: { params: {} },
      expect: { android: { result: true } },
    })
  );

  const snippets = [
    'invalid JSON: Unexpected token',
    'unknown top-level key "covers"',
    '"method" must be a string',
    'file name must be <method>.<case>.json for StripePayments.createPaymentMethod',
    'unknown method StripeSdk.notARealMethod',
    'StripePayments.createPaymentMethod belongs to family "payments-confirm", not "core"',
    '"input" must be an object keyed by parameter name',
    'input "extra" is not a parameter of StripePayments.createPaymentMethod',
    'input keys must follow the spec order (params, options, client)',
    '"platforms" must be a non-empty subset of ["ios", "android"]',
    '"expect" must be an object with ios, android, and shared',
    'unknown expect block "web"',
    'expect.ios is set but the fixture skips ios',
    'OnrampSdk.initialise exists only on android',
    '"result" is pinned only on ios, but StripePayments.createPaymentMethod exists on both platforms',
    'parityGaps["missing"] is not an assertion key',
    'the fixture asserts nothing',
    '"result" is in shared and in a platform block',
    '"result" differs between iOS and Android; move it to shared or document it in parityGaps',
    '"result" is asserted only on iOS; assert it in shared, or document it in platformOnly or parityGaps',
    'a single-platform fixture has no shared block',
    'parityGaps["result"] needs a reason',
    'platformOnly["missing"] is not a platform-only assertion key',
    'a single-platform fixture needs a description saying why',
  ];
  for (const snippet of snippets) {
    requireProblem(problems, snippet, 'fixture shape', fail);
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const familiesArg = process.argv.find((arg) => arg.startsWith('--families='));
  const fixturesDirArg = process.argv.find((arg) =>
    arg.startsWith('--fixtures-dir=')
  );
  const fixturesRoot = fixturesDirArg
    ? path.resolve(fixturesDirArg.slice('--fixtures-dir='.length))
    : fixturesDir;
  const status = runBridgeFixtureChecks(loadParsedFixtures(fixturesRoot), {
    families: familiesArg
      ? familiesArg.slice('--families='.length).split(',').filter(Boolean)
      : undefined,
    fixturesRoot,
  });
  if (status !== 0) process.exit(status);
}
