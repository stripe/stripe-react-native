import {
  parseComponentHeightChanged,
  parseSheetChanged,
  scriptsRevision,
} from '../src/inline';

describe('inline host messages', () => {
  it('clamps component height and rejects values that are not finite numbers', () => {
    expect(parseComponentHeightChanged(null)).toBeUndefined();
    expect(parseComponentHeightChanged('12')).toBeUndefined();
    expect(parseComponentHeightChanged({})).toBeUndefined();
    expect(parseComponentHeightChanged({ height: Number.NaN })).toBeUndefined();
    expect(
      parseComponentHeightChanged({ height: Number.POSITIVE_INFINITY })
    ).toBeUndefined();
    expect(parseComponentHeightChanged({ height: -4 })).toBe(0);
    expect(parseComponentHeightChanged({ height: 10001 })).toBe(10000);
    expect(parseComponentHeightChanged({ height: 12.5 })).toBe(12.5);
  });

  it('parses sheet changes and defaults dismissible to true', () => {
    expect(parseSheetChanged(undefined)).toBeUndefined();
    expect(parseSheetChanged('sheet')).toBeUndefined();
    expect(parseSheetChanged([])).toBeUndefined();
    expect(parseSheetChanged({ height: 10 })).toBeUndefined();
    expect(parseSheetChanged({ sheetId: 's', height: '10' })).toBeUndefined();
    expect(
      parseSheetChanged({ sheetId: 's', height: 10, dismissible: 'yes' })
    ).toBeUndefined();
    expect(parseSheetChanged({ sheetId: 's', height: 10 })).toEqual({
      sheetId: 's',
      height: 10,
      dismissible: true,
    });
    expect(
      parseSheetChanged({ sheetId: 's', height: -1, dismissible: false })
    ).toEqual({
      sheetId: 's',
      height: 0,
      dismissible: false,
    });
  });

  it('hashes the injected script, including an empty script', () => {
    expect(scriptsRevision('')).toBe(0);
    expect(scriptsRevision('abc')).toBe(
      ('a'.charCodeAt(0) * 31 + 'b'.charCodeAt(0)) * 31 + 'c'.charCodeAt(0)
    );
  });
});
