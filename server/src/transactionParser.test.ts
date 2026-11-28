import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { interpret } from './transactionParser.js';

test('parses a customer and amount from a short credit command', () => {
  const result = interpret('credit ramesh 100');

  assert.equal(result.type, 'credit_sale');
  assert.equal(result.customer, 'ramesh');
  assert.equal(result.amount, 100);
  assert.deepEqual(result.missing, []);
});

test('keeps credit transaction context when the customer is supplied after clarification', () => {
  const result = interpret('credit to ramesh 100');

  assert.equal(result.type, 'credit_sale');
  assert.equal(result.customer, 'ramesh');
  assert.equal(result.amount, 100);
  assert.equal(result.status, 'preview');
});
