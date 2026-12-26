DROP TABLE IF EXISTS webauthn_credentials;
--> statement-breakpoint
DELETE FROM settings WHERE k = 'webauthn_challenges';
