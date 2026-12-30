-- A database made by the last version before the server was shared with the other apps.
CREATE TABLE backup_tokens (
	hash       BLOB PRIMARY KEY,
	id         TEXT NOT NULL UNIQUE, -- to name it by, as the token itself is secret
	user_id    INTEGER NOT NULL REFERENCES users(id),
	created_at INTEGER NOT NULL,
	used_at    INTEGER NOT NULL      -- 0 if it never was
);
INSERT INTO "backup_tokens" VALUES(X'85EA03916DB3E1F1982280398A88A7FD6544AA78D4FA9DDC6311A5F477E98CE8','jvXTYqy9BvjR',1,1767085200,0);
CREATE TABLE challenges (
	hash       BLOB PRIMARY KEY,
	purpose    TEXT NOT NULL,
	link_hash  BLOB,             -- of the link they came with
	user_id    INTEGER,          -- who the passkey is for, if they exist
	sub        TEXT NOT NULL,    -- of a new user
	name       TEXT NOT NULL,    -- of a new user
	expires_at INTEGER NOT NULL
);
CREATE TABLE links (
	hash       BLOB PRIMARY KEY,
	user_id    INTEGER,          -- NULL for an invitation
	expires_at INTEGER NOT NULL
);
CREATE TABLE meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
INSERT INTO "meta" VALUES('instance','ft2Y585SIHA7');
CREATE TABLE passkeys (
	id         TEXT PRIMARY KEY, -- chosen by the device, as base64url
	user_id    INTEGER NOT NULL REFERENCES users(id),
	public_key BLOB NOT NULL,
	name       TEXT NOT NULL,    -- the device it was made on
	created_at INTEGER NOT NULL,
	used_at    INTEGER NOT NULL
);
INSERT INTO "passkeys" VALUES('TUk2S1JYQksyQklSQUs2RUVIR09ZWDJEWk8',1,X'3059301306072A8648CE3D020106082A8648CE3D03010703420004047982AE1BF3B8342232B9EF144E0B8237BD31FE12589B28DAA29675F14CEF3FCC7D7831AFF95C6179D3927139660025B377A5FB57C73164D49BE1B871C593BD','Passkey',1767085200,1767085200);
CREATE TABLE records (
	user_id    INTEGER NOT NULL REFERENCES users(id),
	id         TEXT NOT NULL,
	updated_at REAL NOT NULL,
	deleted    INTEGER NOT NULL,
	seq        INTEGER NOT NULL,
	data       TEXT NOT NULL,
	PRIMARY KEY (user_id, id)
) WITHOUT ROWID;
INSERT INTO "records" VALUES(1,'0b7e1f0a-93b5-4c1e-8d52-6a4f1c2d3e4f',1766903600000.0,0,3,'{"deleted":false,"endedAt":1766903600000,"id":"0b7e1f0a-93b5-4c1e-8d52-6a4f1c2d3e4f","plan":["ex-squat","ex-knaboj-å"],"routineId":"5d2c9a3e-1b47-4f60-9e8a-7c6b5a493827","startedAt":1766900000000,"type":"session","updatedAt":1766903600000}');
INSERT INTO "records" VALUES(1,'11111111-2222-4333-8444-555555555555',1766900060000.0,0,4,'{"at":1766900060000.25,"deleted":false,"exerciseId":"ex-squat","id":"11111111-2222-4333-8444-555555555555","reps":5,"sessionId":"0b7e1f0a-93b5-4c1e-8d52-6a4f1c2d3e4f","type":"set","updatedAt":1766900060000,"warmup":false,"weight":102.5}');
INSERT INTO "records" VALUES(1,'11111111-2222-4333-8444-666666666666',1766900090000.0,1,5,'{"at":1766900030000,"deleted":true,"exerciseId":"ex-squat","id":"11111111-2222-4333-8444-666666666666","reps":5,"sessionId":"0b7e1f0a-93b5-4c1e-8d52-6a4f1c2d3e4f","type":"set","updatedAt":1766900090000,"warmup":true,"weight":60}');
INSERT INTO "records" VALUES(1,'22222222-2222-4333-8444-555555555555',1766909000000.0,0,7,'{"deleted":false,"endedAt":null,"id":"22222222-2222-4333-8444-555555555555","startedAt":1766909000000,"type":"session","updatedAt":1766909000000}');
INSERT INTO "records" VALUES(1,'5d2c9a3e-1b47-4f60-9e8a-7c6b5a493827',1766899999000.0,0,6,'{"createdAt":1766899999000,"deleted":false,"exercises":["ex-squat","ex-knaboj-å"],"id":"5d2c9a3e-1b47-4f60-9e8a-7c6b5a493827","name":"Push \u0026 pull","type":"routine","updatedAt":1766899999000}');
INSERT INTO "records" VALUES(1,'ex-knaboj-å',1766900000000.5,0,2,'{"deleted":false,"id":"ex-knaboj-å","name":"Knäböj \u003ctung\u003e å","type":"exercise","updatedAt":1766900000000.5}');
INSERT INTO "records" VALUES(1,'ex-squat',1766900000000.0,0,1,'{"deleted":false,"id":"ex-squat","name":"Squat","type":"exercise","updatedAt":1766900000000}');
INSERT INTO "records" VALUES(1,'something',1766900000000.0,0,8,'{"deleted":false,"id":"something","type":"later","updatedAt":1766900000000,"x":1}');
INSERT INTO "records" VALUES(2,'ex-squat',1766900000000.0,0,1,'{"deleted":false,"id":"ex-squat","name":"Alice''s squat","type":"exercise","updatedAt":1766900000000}');
CREATE TABLE sessions (
	token_hash BLOB PRIMARY KEY,
	user_id    INTEGER NOT NULL REFERENCES users(id),
	expires_at INTEGER NOT NULL
, passkey_id TEXT);
INSERT INTO "sessions" VALUES(X'2199E32A3A10E3F4B3DDF949E63CFDED7DB4C6CDB7318192C829F2871FAC4371',1,4102444800,'TUk2S1JYQksyQklSQUs2RUVIR09ZWDJEWk8');
INSERT INTO "sessions" VALUES(X'414929F82A96494DDAE20546763ED943EEDCEFB07B8D4485957AA890A6ADD482',2,4102444800,NULL);
CREATE TABLE users (
	id     INTEGER PRIMARY KEY,
	issuer TEXT NOT NULL,
	sub    TEXT NOT NULL,
	name   TEXT NOT NULL DEFAULT '',
	UNIQUE (issuer, sub)
);
INSERT INTO "users" VALUES(1,'passkey','O0gR-i4UBdQI-Jkrrr9VWg','Sam');
INSERT INTO "users" VALUES(2,'https://id.example.com','alice-1','Alice');
CREATE INDEX records_seq ON records (user_id, seq);
