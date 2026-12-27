PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
INSERT INTO meta VALUES('schema_version','3');
CREATE TABLE dropped(change_key TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE tasks(
        id TEXT PRIMARY KEY, kind TEXT, name TEXT, title TEXT, created TEXT,
        due TEXT, completed TEXT, recurrence TEXT, previous_id TEXT,
        reminders TEXT, list_id TEXT, sort_order INTEGER, alert_weight TEXT,
        status TEXT, series_id TEXT, blocked_by_ids TEXT, after_ids TEXT,
        body TEXT, extra TEXT, deleted INTEGER NOT NULL DEFAULT 0, makes TEXT);
INSERT INTO tasks VALUES('a1a1a1a1a1a1a1a1a1a1','quests','Water plants',NULL,'2026-12-15','2027-01-01',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL);
INSERT INTO tasks VALUES('b2b2b2b2b2b2b2b2b2b2','quests','Pay rent',NULL,'2026-12-15','2027-01-01',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL);
INSERT INTO tasks VALUES('d4d4d4d4d4d4d4d4d4d4','tasks','Call Mum','Call Mum','2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL);
INSERT INTO tasks VALUES('f6f6f6f6f6f6f6f6f6f6','tasks','Buy milk',NULL,'2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL);
INSERT INTO tasks VALUES('c3c3c3c3c3c3c3c3c3c3','deeds','Paint the fence',NULL,'2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'active',NULL,NULL,NULL,NULL,NULL,0,NULL);
CREATE TABLE lists(
        id TEXT PRIMARY KEY, name TEXT, created TEXT, body TEXT, extra TEXT,
        deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE clock(
        tbl TEXT, row TEXT, col TEXT, stamp TEXT,
        PRIMARY KEY(tbl,row,col)) WITHOUT ROWID;
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','created','1800000000000-0001-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','due','1800000002000-0000-phone-12345678');
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','kind','1800000004000-0000-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','name','1800000000000-0000-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','created','1800000000000-0003-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','due','1800000002000-0001-phone-12345678');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','kind','1800000004000-0001-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','name','1800000000000-0002-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','c3c3c3c3c3c3c3c3c3c3','created','1800000005000-0004-phone-12345678');
INSERT INTO clock VALUES('tasks','c3c3c3c3c3c3c3c3c3c3','kind','1800000004000-0002-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','c3c3c3c3c3c3c3c3c3c3','name','1800000005000-0003-phone-12345678');
INSERT INTO clock VALUES('tasks','c3c3c3c3c3c3c3c3c3c3','status','1800000004000-0005-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','created','1800000000000-0007-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','kind','1800000000000-0004-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','name','1800000000000-0005-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','title','1800000000000-0006-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','created','1800000000000-000a-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','kind','1800000000000-0008-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','name','1800000000000-0009-desk-bbbbbbbb');
CREATE TABLE log(
        stamp TEXT, tbl TEXT, row TEXT, col TEXT, val TEXT, node TEXT,
        pushed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(stamp,tbl,row,col)) WITHOUT ROWID;
CREATE TABLE rejected(
        id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL,
        change TEXT NOT NULL, reason TEXT NOT NULL, message TEXT NOT NULL,
        UNIQUE(source,change));
CREATE TABLE changes(
      seq INTEGER PRIMARY KEY AUTOINCREMENT, stamp TEXT, tbl TEXT, row TEXT,
      col TEXT, val TEXT, node TEXT, UNIQUE(stamp,tbl,row,col));
INSERT INTO changes VALUES(1,'1800000000000-0000-desk-bbbbbbbb','tasks','a1a1a1a1a1a1a1a1a1a1','name','"Water plants"','desk-bbbbbbbb');
INSERT INTO changes VALUES(2,'1800000000000-0001-desk-bbbbbbbb','tasks','a1a1a1a1a1a1a1a1a1a1','created','"2026-12-15"','desk-bbbbbbbb');
INSERT INTO changes VALUES(3,'1800000000000-0002-desk-bbbbbbbb','tasks','b2b2b2b2b2b2b2b2b2b2','name','"Pay rent"','desk-bbbbbbbb');
INSERT INTO changes VALUES(4,'1800000000000-0003-desk-bbbbbbbb','tasks','b2b2b2b2b2b2b2b2b2b2','created','"2026-12-15"','desk-bbbbbbbb');
INSERT INTO changes VALUES(5,'1800000000000-0004-desk-bbbbbbbb','tasks','d4d4d4d4d4d4d4d4d4d4','kind','"tasks"','desk-bbbbbbbb');
INSERT INTO changes VALUES(6,'1800000000000-0005-desk-bbbbbbbb','tasks','d4d4d4d4d4d4d4d4d4d4','name','"Call Mum"','desk-bbbbbbbb');
INSERT INTO changes VALUES(7,'1800000000000-0006-desk-bbbbbbbb','tasks','d4d4d4d4d4d4d4d4d4d4','title','"Call Mum"','desk-bbbbbbbb');
INSERT INTO changes VALUES(8,'1800000000000-0007-desk-bbbbbbbb','tasks','d4d4d4d4d4d4d4d4d4d4','created','"2026-12-15"','desk-bbbbbbbb');
INSERT INTO changes VALUES(9,'1800000000000-0008-desk-bbbbbbbb','tasks','f6f6f6f6f6f6f6f6f6f6','kind','"tasks"','desk-bbbbbbbb');
INSERT INTO changes VALUES(10,'1800000000000-0009-desk-bbbbbbbb','tasks','f6f6f6f6f6f6f6f6f6f6','name','"Buy milk"','desk-bbbbbbbb');
INSERT INTO changes VALUES(11,'1800000000000-000a-desk-bbbbbbbb','tasks','f6f6f6f6f6f6f6f6f6f6','created','"2026-12-15"','desk-bbbbbbbb');
INSERT INTO changes VALUES(12,'1800000002000-0000-phone-12345678','tasks','a1a1a1a1a1a1a1a1a1a1','due','"2027-01-01"','phone-12345678');
INSERT INTO changes VALUES(13,'1800000002000-0001-phone-12345678','tasks','b2b2b2b2b2b2b2b2b2b2','due','"2027-01-01"','phone-12345678');
INSERT INTO changes VALUES(14,'1800000004000-0000-desk-bbbbbbbb','tasks','a1a1a1a1a1a1a1a1a1a1','kind','"quests"','desk-bbbbbbbb');
INSERT INTO changes VALUES(15,'1800000004000-0001-desk-bbbbbbbb','tasks','b2b2b2b2b2b2b2b2b2b2','kind','"quests"','desk-bbbbbbbb');
INSERT INTO changes VALUES(16,'1800000004000-0002-desk-bbbbbbbb','tasks','c3c3c3c3c3c3c3c3c3c3','kind','"deeds"','desk-bbbbbbbb');
INSERT INTO changes VALUES(17,'1800000004000-0003-desk-bbbbbbbb','tasks','c3c3c3c3c3c3c3c3c3c3','name','"Paint the fence"','desk-bbbbbbbb');
INSERT INTO changes VALUES(18,'1800000004000-0004-desk-bbbbbbbb','tasks','c3c3c3c3c3c3c3c3c3c3','created','"2026-12-15"','desk-bbbbbbbb');
INSERT INTO changes VALUES(19,'1800000004000-0005-desk-bbbbbbbb','tasks','c3c3c3c3c3c3c3c3c3c3','status','"active"','desk-bbbbbbbb');
INSERT INTO changes VALUES(20,'1800000005000-0003-phone-12345678','tasks','c3c3c3c3c3c3c3c3c3c3','name','"Paint the fence"','phone-12345678');
INSERT INTO changes VALUES(21,'1800000005000-0004-phone-12345678','tasks','c3c3c3c3c3c3c3c3c3c3','created','"2026-12-15"','phone-12345678');
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence VALUES('changes',21);
CREATE INDEX log_unpushed ON log(pushed) WHERE pushed=0;
COMMIT;
