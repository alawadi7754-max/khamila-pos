ALTER TABLE store_settlements ADD COLUMN source TEXT NOT NULL DEFAULT 'admin';
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN verified INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN up_to_invoice_id INTEGER;
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN up_to_number TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN orders_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN period_from TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE store_settlements ADD COLUMN covered TEXT NOT NULL DEFAULT '[]';
