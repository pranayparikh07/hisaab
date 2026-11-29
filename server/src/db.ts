import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const dbPath = process.env.DATABASE_PATH || (
  process.env.VERCEL
    ? path.join('/tmp', 'bolohisab.db')
    : path.join(process.cwd(), 'data', 'bolohisab.db')
);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDb() {
  db.exec(`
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
  `);
}

export function createDemoBusiness() {
  const insertBusiness = db.prepare(`INSERT INTO businesses (business_name, category, preferred_language, opening_balance, is_demo) VALUES (?,?,?,?,?)`);
  const business = insertBusiness.run('Shree General Store', 'Grocery & general store', 'gu-IN', 10000, 1);
  const businessId = Number(business.lastInsertRowid);
  const insertCustomer = db.prepare(`INSERT INTO customers (business_id, customer_name, phone_number) VALUES (?,?,?)`);
  const ramesh = insertCustomer.run(businessId, 'Ramesh', '');
  const sita = insertCustomer.run(businessId, 'Sita', '');
  const today = new Date();
  const iso = today.toISOString();
  const add = db.prepare(`INSERT INTO transactions (business_id, customer_id, transaction_type, amount, payment_method, description, transaction_date) VALUES (?,?,?,?,?,?,?)`);
  add.run(businessId, null, 'cash_sale', 1500, 'cash', 'Cash sale', iso);
  add.run(businessId, null, 'upi_sale', 850, 'upi', 'UPI sale', iso);
  add.run(businessId, null, 'card_sale', 600, 'card', 'Card sale', iso);
  add.run(businessId, sita.lastInsertRowid, 'credit_sale', 750, null, 'Credit sale', iso);
  add.run(businessId, sita.lastInsertRowid, 'customer_repayment', 300, 'cash', 'Repayment received', iso);
  add.run(businessId, null, 'business_expense', 5000, 'cash', 'Shop rent', iso);
  add.run(businessId, null, 'stock_purchase', 3000, 'upi', 'Stock purchase', iso);
  return db.prepare('SELECT * FROM businesses WHERE id=?').get(businessId);
}
