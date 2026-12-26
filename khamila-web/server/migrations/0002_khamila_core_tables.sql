CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE branches (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', permissions TEXT NOT NULL DEFAULT '[]', branch_id INTEGER, active INTEGER NOT NULL DEFAULT 1, failed_attempts INTEGER NOT NULL DEFAULT 0, last_login_at INTEGER, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, notes TEXT NOT NULL DEFAULT '', measurements TEXT NOT NULL DEFAULT '{}', usual_additions TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE measurement_history (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, measurements TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE stores (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', manager TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', logo_blob TEXT, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE models (id INTEGER PRIMARY KEY AUTOINCREMENT, store_id INTEGER NOT NULL, name TEXT NOT NULL, sku TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', fabric TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', cut TEXT NOT NULL DEFAULT '', sleeve TEXT NOT NULL DEFAULT '', cloosh TEXT NOT NULL DEFAULT '', additions TEXT NOT NULL DEFAULT '', fabric_qty REAL NOT NULL DEFAULT 0, base_price REAL NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', image_blob TEXT, extra_images TEXT NOT NULL DEFAULT '[]', versions TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE inventory_items (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_type TEXT NOT NULL DEFAULT 'workshop', store_id INTEGER, name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', width TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'متر', qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, supplier_name TEXT NOT NULL DEFAULT '', purchase_price REAL NOT NULL DEFAULT 0, last_supply TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE stock_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, kind TEXT NOT NULL, qty REAL NOT NULL, reason TEXT NOT NULL DEFAULT '', invoice_id INTEGER, actor TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE, type TEXT NOT NULL, customer_id INTEGER, customer_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', store_id INTEGER, model_id INTEGER, branch_id INTEGER, employee TEXT NOT NULL DEFAULT '', subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax_amount REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, remaining REAL NOT NULL DEFAULT 0, production_status TEXT NOT NULL DEFAULT 'in_progress', receipt_status TEXT NOT NULL DEFAULT 'not_received', payment_status TEXT NOT NULL DEFAULT 'unpaid', barcode TEXT NOT NULL UNIQUE, tracking_token TEXT NOT NULL UNIQUE, due_date TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL DEFAULT '{}', cancelled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, cash REAL NOT NULL DEFAULT 0, card REAL NOT NULL DEFAULT 0, employee TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'أخرى', amount REAL NOT NULL DEFAULT 0, date TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT 'cash', beneficiary TEXT NOT NULL DEFAULT '', employee TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', receipt_blob TEXT, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE staff (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', job TEXT NOT NULL DEFAULT '', start_date TEXT NOT NULL DEFAULT '', salary REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE staff_tx (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'cash', date TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE suppliers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '', goods TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL, fabric TEXT NOT NULL DEFAULT '', qty REAL NOT NULL DEFAULT 0, price_per_meter REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, remaining REAL NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'cash', invoice_no TEXT NOT NULL DEFAULT '', date TEXT NOT NULL DEFAULT '', image_blob TEXT, inventory_item_id INTEGER, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE supplier_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL, purchase_id INTEGER, amount REAL NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'cash', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE closings (id INTEGER PRIMARY KEY AUTOINCREMENT, period_type TEXT NOT NULL, period_key TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'closed', actor TEXT NOT NULL DEFAULT '', reopened_reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', before TEXT NOT NULL DEFAULT '', after TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX stock_movements_invoice_item_kind ON stock_movements (invoice_id, item_id, kind) WHERE invoice_id IS NOT NULL;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
