import Database from 'better-sqlite3';
import { Pool } from 'pg';
import fs from 'node:fs';
import path from 'node:path';

type Row = Record<string, any>;
type RunResult = { changes: number; lastInsertRowid: number };

const databaseUrl = process.env.DATABASE_URL;
const sqlitePath = process.env.DATABASE_PATH || (
  process.env.VERCEL
    ? path.join('/tmp', 'bolohisab.db')
    : path.join(process.cwd(), 'data', 'bolohisab.db')
);

let sqlite: Database.Database | undefined;
let pool: Pool | undefined;

if (databaseUrl) {
  pool = new Pool({ connectionString: databaseUrl, max: 5 });
} else {
  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  sqlite = new Database(sqlitePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
}

function postgresParams(sql: string) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

export const db = {
  exec: async (sql: string): Promise<void> => {
    if (pool) await pool.query(sql);
    else sqlite!.exec(sql);
  },
  prepare: (sql: string) => ({
    get: async (...params: unknown[]): Promise<Row | undefined> => {
      if (pool) {
        const result = await pool.query<Row>(postgresParams(sql), params);
        return result.rows[0];
      }
      return sqlite!.prepare(sql).get(...params) as Row | undefined;
    },
    all: async (...params: unknown[]): Promise<Row[]> => {
      if (pool) {
        const result = await pool.query<Row>(postgresParams(sql), params);
        return result.rows;
      }
      return sqlite!.prepare(sql).all(...params) as Row[];
    },
    run: async (...params: unknown[]): Promise<RunResult> => {
      if (pool) {
        const insert = /^\s*INSERT\b/i.test(sql);
        const query = insert && !/\bRETURNING\b/i.test(sql)
          ? `${postgresParams(sql)} RETURNING id`
          : postgresParams(sql);
        const result = await pool.query<Row>(query, params);
        return {
          changes: result.rowCount || 0,
          lastInsertRowid: Number(result.rows[0]?.id || 0)
        };
      }
      const result = sqlite!.prepare(sql).run(...params);
      return { changes: result.changes, lastInsertRowid: Number(result.lastInsertRowid) };
    }
  })
};

const sqliteSchema = `
  CREATE TABLE IF NOT EXISTS businesses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_name TEXT NOT NULL,
    category TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'en-IN',
    opening_balance REAL NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    customer_name TEXT NOT NULL,
    phone_number TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(business_id) REFERENCES businesses(id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_name ON customers(business_id, lower(customer_name));
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    customer_id INTEGER,
    transaction_type TEXT NOT NULL CHECK(transaction_type IN ('cash_sale','upi_sale','card_sale','credit_sale','customer_repayment','business_expense','stock_purchase')),
    amount REAL NOT NULL CHECK(amount > 0),
    payment_method TEXT,
    description TEXT NOT NULL DEFAULT '',
    transaction_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reversed','edited')),
    FOREIGN KEY(business_id) REFERENCES businesses(id) ON DELETE CASCADE,
    FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_transactions_business_date ON transactions(business_id, transaction_date);
  CREATE INDEX IF NOT EXISTS idx_transactions_customer ON transactions(customer_id);
  CREATE TABLE IF NOT EXISTS transaction_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL,
    previous_values TEXT,
    updated_values TEXT,
    action_type TEXT NOT NULL,
    action_timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    language TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(business_id) REFERENCES businesses(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS conversation_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    speaker TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
`;

const postgresSchema = `
  CREATE TABLE IF NOT EXISTS businesses (
    id SERIAL PRIMARY KEY,
    business_name TEXT NOT NULL,
    category TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'en-IN',
    opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL,
    phone_number TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_name ON customers(business_id, lower(customer_name));
  CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    transaction_type TEXT NOT NULL CHECK(transaction_type IN ('cash_sale','upi_sale','card_sale','credit_sale','customer_repayment','business_expense','stock_purchase')),
    amount DOUBLE PRECISION NOT NULL CHECK(amount > 0),
    payment_method TEXT,
    description TEXT NOT NULL DEFAULT '',
    transaction_date TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reversed','edited'))
  );
  CREATE INDEX IF NOT EXISTS idx_transactions_business_date ON transactions(business_id, transaction_date);
  CREATE INDEX IF NOT EXISTS idx_transactions_customer ON transactions(customer_id);
  CREATE TABLE IF NOT EXISTS transaction_audit (
    id SERIAL PRIMARY KEY,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    previous_values TEXT,
    updated_values TEXT,
    action_type TEXT NOT NULL,
    action_timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS conversation_messages (
    id SERIAL PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    speaker TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

export async function initDb() {
  await db.exec(pool ? postgresSchema : sqliteSchema);
}

export async function createDemoBusiness() {
  const business = await db.prepare(`INSERT INTO businesses (business_name, category, preferred_language, opening_balance, is_demo) VALUES (?,?,?,?,?)`)
    .run('Shree General Store', 'Grocery & general store', 'en-IN', 10000, 1);
  const businessId = business.lastInsertRowid;
  const insertCustomer = db.prepare(`INSERT INTO customers (business_id, customer_name, phone_number) VALUES (?,?,?)`);
  const ramesh = await insertCustomer.run(businessId, 'Ramesh', '');
  const sita = await insertCustomer.run(businessId, 'Sita', '');
  const iso = new Date().toISOString();
  const add = db.prepare(`INSERT INTO transactions (business_id, customer_id, transaction_type, amount, payment_method, description, transaction_date) VALUES (?,?,?,?,?,?,?)`);
  await add.run(businessId, null, 'cash_sale', 1500, 'cash', 'Cash sale', iso);
  await add.run(businessId, null, 'upi_sale', 850, 'upi', 'UPI sale', iso);
  await add.run(businessId, null, 'card_sale', 600, 'card', 'Card sale', iso);
  await add.run(businessId, sita.lastInsertRowid, 'credit_sale', 750, null, 'Credit sale', iso);
  await add.run(businessId, sita.lastInsertRowid, 'customer_repayment', 300, 'cash', 'Repayment received', iso);
  await add.run(businessId, null, 'business_expense', 5000, 'cash', 'Shop rent', iso);
  await add.run(businessId, null, 'stock_purchase', 3000, 'upi', 'Stock purchase', iso);
  return db.prepare('SELECT * FROM businesses WHERE id=?').get(businessId);
}
