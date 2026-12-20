import { toSafeInteger } from '../../../src/utils/number.js';

describe('toSafeInteger', () => {
  it.each([
    { value: '123', expected: 123 },
    { value: '-456', expected: -456 },
    { value: '0', expected: 0 },
    { value: '-0', expected: 0 },
    { value: Number.MAX_SAFE_INTEGER.toString(), expected: 9007199254740991 },
    { value: Number.MIN_SAFE_INTEGER.toString(), expected: -9007199254740991 },
  ] as const)('should return the expected integer for $value', ({ value, expected }) => {
    expect(toSafeInteger(value)).toBe(expected);
  });

  it.each([
    undefined,
    'abc',
    '2e1',
    '12.3',
    ' 123 ',
    '0123',
    '',
    ' ',
    (Number.MAX_SAFE_INTEGER + 1).toString(),
    (Number.MIN_SAFE_INTEGER - 1).toString(),
  ] as const)('should return undefined for %s', (input) => {
    expect(toSafeInteger(input)).toBeUndefined();
  });
});
