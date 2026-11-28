import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { interpret } from './transactionParser.js';

test('parses Hindi digits and a Hindi credit sale', () => {
  const result = interpret('रमेश को ५०० रुपये उधार दिए');

  assert.equal(result.type, 'credit_sale');
  assert.equal(result.customer, 'रमेश');
  assert.equal(result.amount, 500);
  assert.equal(result.status, 'preview');
});

test('parses Gujarati digits, customer name and credit sale', () => {
  const result = interpret('રમેશને ૫૦૦ રૂપિયા ઉધાર આપ્યા');

  assert.equal(result.type, 'credit_sale');
  assert.equal(result.customer, 'રમેશ');
  assert.equal(result.amount, 500);
  assert.equal(result.status, 'preview');
});

test('does not classify a repayment as a second sale', () => {
  const result = interpret('રમેશે ૨૦૦ રૂપિયા પાછા આપ્યા');

  assert.equal(result.type, 'customer_repayment');
  assert.equal(result.amount, 200);
});
