import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import Database from 'better-sqlite3';

test('SQLite driver opens a database and persists a row for the connection', () => {
  const database = new Database(':memory:');
  try {
    database.exec('CREATE TABLE smoke_test (value TEXT NOT NULL)');
    database.prepare('INSERT INTO smoke_test (value) VALUES (?)').run('node-runtime-ok');
    const row = database.prepare('SELECT value FROM smoke_test').get() as { value: string };
    assert.equal(row.value, 'node-runtime-ok');
  } finally {
    database.close();
  }
});
