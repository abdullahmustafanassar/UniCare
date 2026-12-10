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
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS occupied_visit_times AS
SELECT b.id,b.slot,b.patient,s.date,s.time,s.doctor,json_extract(d.data,'$.account') AS clinician
FROM bookings b JOIN slots s ON s.id=b.slot
LEFT JOIN records d ON d.kind='doctor' AND d.id=s.doctor
WHERE b.state<>'Cancelled';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS prevent_overlapping_visit_insert BEFORE INSERT ON bookings
WHEN NEW.state<>'Cancelled' AND EXISTS (
 SELECT 1 FROM slots target
 LEFT JOIN records d ON d.kind='doctor' AND d.id=target.doctor
 JOIN occupied_visit_times busy ON busy.date=target.date AND busy.time=target.time
 WHERE target.id=NEW.slot AND (busy.patient=NEW.patient OR busy.doctor=target.doctor OR
 (busy.clinician<>'' AND busy.clinician=json_extract(d.data,'$.account'))))
BEGIN SELECT RAISE(IGNORE); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS prevent_overlapping_visit_move BEFORE UPDATE OF slot ON bookings
WHEN NEW.slot<>OLD.slot AND NEW.state<>'Cancelled' AND EXISTS (
 SELECT 1 FROM slots target
 LEFT JOIN records d ON d.kind='doctor' AND d.id=target.doctor
 JOIN occupied_visit_times busy ON busy.date=target.date AND busy.time=target.time
 WHERE target.id=NEW.slot AND busy.id<>OLD.id AND (busy.patient=NEW.patient OR busy.doctor=target.doctor OR
 (busy.clinician<>'' AND busy.clinician=json_extract(d.data,'$.account'))))
BEGIN SELECT RAISE(IGNORE); END;
