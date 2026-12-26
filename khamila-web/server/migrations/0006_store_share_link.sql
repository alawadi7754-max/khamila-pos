ALTER TABLE stores ADD COLUMN share_token TEXT;
--> statement-breakpoint
ALTER TABLE stores ADD COLUMN share_show_price INTEGER NOT NULL DEFAULT 0;
