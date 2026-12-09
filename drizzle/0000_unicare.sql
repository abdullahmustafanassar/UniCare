CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, role TEXT NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, lookup INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, account TEXT NOT NULL, template TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS slots (id TEXT PRIMARY KEY, doctor TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, UNIQUE(doctor,date,time));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, patient TEXT NOT NULL, slot TEXT NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS booking_active_slot ON bookings(slot) WHERE state <> 'Cancelled';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL, subject TEXT NOT NULL, created TEXT NOT NULL);
