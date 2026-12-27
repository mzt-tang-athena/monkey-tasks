PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
INSERT INTO meta VALUES('clock','[1800000005000,4]');
INSERT INTO meta VALUES('cursor','13');
INSERT INTO meta VALUES('offset','0');
INSERT INTO meta VALUES('schema_version','1');
INSERT INTO meta VALUES('sync_error','Cannot reach the server');
INSERT INTO meta VALUES('sync_failures','1');
INSERT INTO meta VALUES('sync_ok','1800000003000');
INSERT INTO meta VALUES('sync_retry','1800000010000');
CREATE TABLE tasks(
        id TEXT PRIMARY KEY, kind TEXT, name TEXT, title TEXT, created TEXT,
        due TEXT, completed TEXT, recurrence TEXT, previous_id TEXT,
        reminders TEXT, list_id TEXT, sort_order INTEGER, alert_weight TEXT,
        status TEXT, series_id TEXT, blocked_by_ids TEXT, after_ids TEXT,
        body TEXT, extra TEXT, deleted INTEGER NOT NULL DEFAULT 0);
INSERT INTO tasks VALUES('a1a1a1a1a1a1a1a1a1a1',NULL,'Water plants',NULL,'2026-12-15','2027-01-01',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO tasks VALUES('b2b2b2b2b2b2b2b2b2b2',NULL,'Pay rent',NULL,'2026-12-15','2027-01-01',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO tasks VALUES('d4d4d4d4d4d4d4d4d4d4','tasks','Call Mum','Call Mum tonight','2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO tasks VALUES('f6f6f6f6f6f6f6f6f6f6','tasks','Buy milk',NULL,'2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO tasks VALUES('e5e5e5e5e5e5e5e5e5e5','tasks','Book flights','Book flights','2026-12-15',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
CREATE TABLE lists(
        id TEXT PRIMARY KEY, name TEXT, created TEXT, body TEXT, extra TEXT,
        deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE clock(
        tbl TEXT, row TEXT, col TEXT, stamp TEXT,
        PRIMARY KEY(tbl,row,col)) WITHOUT ROWID;
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','created','1800000000000-0001-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','due','1800000002000-0000-phone-12345678');
INSERT INTO clock VALUES('tasks','a1a1a1a1a1a1a1a1a1a1','name','1800000000000-0000-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','created','1800000000000-0003-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','due','1800000002000-0001-phone-12345678');
INSERT INTO clock VALUES('tasks','b2b2b2b2b2b2b2b2b2b2','name','1800000000000-0002-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','created','1800000000000-0007-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','kind','1800000000000-0004-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','name','1800000000000-0005-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','d4d4d4d4d4d4d4d4d4d4','title','1800000005000-0000-phone-12345678');
INSERT INTO clock VALUES('tasks','e5e5e5e5e5e5e5e5e5e5','created','1800000005000-0004-phone-12345678');
INSERT INTO clock VALUES('tasks','e5e5e5e5e5e5e5e5e5e5','kind','1800000005000-0001-phone-12345678');
INSERT INTO clock VALUES('tasks','e5e5e5e5e5e5e5e5e5e5','name','1800000005000-0002-phone-12345678');
INSERT INTO clock VALUES('tasks','e5e5e5e5e5e5e5e5e5e5','title','1800000005000-0003-phone-12345678');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','created','1800000000000-000a-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','kind','1800000000000-0008-desk-bbbbbbbb');
INSERT INTO clock VALUES('tasks','f6f6f6f6f6f6f6f6f6f6','name','1800000000000-0009-desk-bbbbbbbb');
CREATE TABLE log(
        stamp TEXT, tbl TEXT, row TEXT, col TEXT, val TEXT, node TEXT,
        pushed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(stamp,tbl,row,col)) WITHOUT ROWID;
INSERT INTO log VALUES('1800000002000-0000-phone-12345678','tasks','a1a1a1a1a1a1a1a1a1a1','due','"2027-01-01"','phone-12345678',1);
INSERT INTO log VALUES('1800000002000-0001-phone-12345678','tasks','b2b2b2b2b2b2b2b2b2b2','due','"2027-01-01"','phone-12345678',1);
INSERT INTO log VALUES('1800000005000-0000-phone-12345678','tasks','d4d4d4d4d4d4d4d4d4d4','title','"Call Mum tonight"','phone-12345678',0);
INSERT INTO log VALUES('1800000005000-0001-phone-12345678','tasks','e5e5e5e5e5e5e5e5e5e5','kind','"tasks"','phone-12345678',0);
INSERT INTO log VALUES('1800000005000-0002-phone-12345678','tasks','e5e5e5e5e5e5e5e5e5e5','name','"Book flights"','phone-12345678',0);
INSERT INTO log VALUES('1800000005000-0003-phone-12345678','tasks','e5e5e5e5e5e5e5e5e5e5','title','"Book flights"','phone-12345678',0);
INSERT INTO log VALUES('1800000005000-0004-phone-12345678','tasks','e5e5e5e5e5e5e5e5e5e5','created','"2026-12-15"','phone-12345678',0);
CREATE INDEX log_unpushed ON log(pushed) WHERE pushed=0;
COMMIT;
