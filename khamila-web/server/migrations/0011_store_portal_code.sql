ALTER TABLE stores ADD COLUMN portal_code_hash TEXT;
--> statement-breakpoint
ALTER TABLE stores ADD COLUMN portal_code_salt TEXT;
--> statement-breakpoint
ALTER TABLE stores ADD COLUMN portal_code_set_at INTEGER;
