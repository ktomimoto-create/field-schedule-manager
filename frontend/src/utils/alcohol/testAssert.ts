// FE動態（fe-dotai）のテストは node:test と node:assert で書かれている。中身を変えずに vitest で回すための置き換え。
import { expect } from 'vitest';

function ok(value: unknown, message?: string): asserts value {
  expect(value, message).toBeTruthy();
}

interface Assert {
  ok(value: unknown, message?: string): asserts value;
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
}

const assert: Assert = {
  ok,
  equal: (actual: unknown, expected: unknown, message?: string) => expect(actual, message).toBe(expected),
  deepEqual: (actual: unknown, expected: unknown, message?: string) => expect(actual, message).toStrictEqual(expected),
};

export default assert;
