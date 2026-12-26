ALTER TABLE store_settlements ADD COLUMN client_op_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX store_settlements_client_op_idx ON store_settlements(client_op_id) WHERE client_op_id <> '';
