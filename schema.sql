CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,name TEXT NOT NULL,key_hash TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS scores(profile_id TEXT NOT NULL REFERENCES profiles(id),game TEXT NOT NULL,best INTEGER NOT NULL,played INTEGER NOT NULL DEFAULT 0,updated TEXT NOT NULL,PRIMARY KEY(profile_id,game));
CREATE TABLE IF NOT EXISTS score_events(profile_id TEXT NOT NULL REFERENCES profiles(id),event_id TEXT NOT NULL,game TEXT NOT NULL,score INTEGER NOT NULL,created TEXT NOT NULL,PRIMARY KEY(profile_id,event_id));
CREATE TRIGGER IF NOT EXISTS score_event_added AFTER INSERT ON score_events BEGIN
  INSERT INTO scores(profile_id,game,best,played,updated) VALUES(NEW.profile_id,NEW.game,NEW.score,1,NEW.created)
  ON CONFLICT(profile_id,game) DO UPDATE SET best=MAX(best,excluded.best),played=played+1,updated=excluded.updated;
END;

CREATE TABLE IF NOT EXISTS social_messages(id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id TEXT NOT NULL REFERENCES profiles(id), room TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', game TEXT, score INTEGER, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS social_room_id ON social_messages(room,id DESC);
CREATE INDEX IF NOT EXISTS social_sender_time ON social_messages(profile_id,created);
CREATE TABLE IF NOT EXISTS shared_bests(profile_id TEXT NOT NULL REFERENCES profiles(id),game TEXT NOT NULL,best INTEGER NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(profile_id,game));
CREATE INDEX IF NOT EXISTS shared_rank ON shared_bests(game,best DESC,updated);

-- Optional provenance for new submissions; historical scores are retained unchanged.
CREATE TABLE IF NOT EXISTS score_event_sources(profile_id TEXT NOT NULL,event_id TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('manual','automatic','unknown')),PRIMARY KEY(profile_id,event_id),FOREIGN KEY(profile_id,event_id) REFERENCES score_events(profile_id,event_id));
CREATE INDEX IF NOT EXISTS score_event_rank_lookup ON score_events(profile_id,game,score,created);

-- Member suggestions; only game title and public URL are exported for curation.
CREATE TABLE IF NOT EXISTS game_suggestions(id INTEGER PRIMARY KEY AUTOINCREMENT,profile_id TEXT NOT NULL REFERENCES profiles(id),title TEXT NOT NULL,url TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS suggestions_sender_time ON game_suggestions(profile_id,created);

-- Passkeys and revocable sessions. Existing profile IDs and recovery hashes remain unchanged.
CREATE TABLE IF NOT EXISTS passkeys(credential_id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES profiles(id),public_key TEXT NOT NULL,counter INTEGER NOT NULL,transports TEXT NOT NULL DEFAULT '[]',created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS passkeys_profile ON passkeys(profile_id);
CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES profiles(id),expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires);
CREATE TABLE IF NOT EXISTS webauthn_flows(flow_hash TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('create','enroll','login')),challenge TEXT NOT NULL,profile_id TEXT,name TEXT,expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS webauthn_flows_expiry ON webauthn_flows(expires);

-- Friend requests and mutual friendships, without modifying existing profiles.
CREATE TABLE IF NOT EXISTS friendships(profile_a TEXT NOT NULL REFERENCES profiles(id),profile_b TEXT NOT NULL REFERENCES profiles(id),requested_by TEXT NOT NULL REFERENCES profiles(id),status TEXT NOT NULL CHECK(status IN ('pending','accepted')),created TEXT NOT NULL,PRIMARY KEY(profile_a,profile_b),CHECK(profile_a<profile_b),CHECK(requested_by IN (profile_a,profile_b)));
CREATE INDEX IF NOT EXISTS friendships_b ON friendships(profile_b,status);
CREATE TABLE IF NOT EXISTS friend_request_events(id INTEGER PRIMARY KEY AUTOINCREMENT,profile_id TEXT NOT NULL REFERENCES profiles(id),created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS friend_request_events_sender ON friend_request_events(profile_id,created);

-- Unique, case-insensitive public usernames, separate from immutable account IDs.
CREATE TABLE IF NOT EXISTS profile_usernames(profile_id TEXT PRIMARY KEY REFERENCES profiles(id),username TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(username) BETWEEN 2 AND 32 AND username NOT GLOB '*[^a-zA-Z0-9_.-]*'));
-- Preserve unambiguous existing names; members with duplicate or unsupported names choose a handle.
INSERT OR IGNORE INTO profile_usernames(profile_id,username)
SELECT p.id,p.name FROM profiles p
WHERE length(p.name) BETWEEN 2 AND 32 AND p.name NOT GLOB '*[^a-zA-Z0-9_.-]*'
AND (SELECT COUNT(*) FROM profiles q WHERE q.name=p.name COLLATE NOCASE)=1
AND NOT EXISTS(SELECT 1 FROM profile_usernames u WHERE u.profile_id=p.id);
