CREATE TABLE notification_reads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  notif_key TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  UNIQUE(user_id, notif_key)
);
