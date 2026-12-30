CREATE TABLE salla_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL UNIQUE,
  merchant_id TEXT NOT NULL DEFAULT '',
  merchant_name TEXT NOT NULL DEFAULT '',
  store_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  access_token TEXT NOT NULL DEFAULT '',
  refresh_token TEXT NOT NULL DEFAULT '',
  token_expires_at INTEGER,
  scope TEXT NOT NULL DEFAULT '',
  last_sync_at INTEGER,
  last_order_at INTEGER,
  last_error TEXT NOT NULL DEFAULT '',
  connected_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX salla_connections_merchant_idx ON salla_connections (merchant_id) WHERE merchant_id <> '';
--> statement-breakpoint
CREATE TABLE salla_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER,
  merchant_id TEXT NOT NULL DEFAULT '',
  event TEXT NOT NULL DEFAULT '',
  salla_order_id TEXT NOT NULL DEFAULT '',
  reference_id TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'received',
  invoice_ids TEXT NOT NULL DEFAULT '[]',
  error TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE salla_product_map (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL,
  product_id TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  model_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX salla_product_map_key_idx ON salla_product_map (store_id, product_id, sku);
