-- Passkeys and revocable sessions. Existing profile IDs and recovery hashes remain unchanged.
CREATE TABLE IF NOT EXISTS passkeys(credential_id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES profiles(id),public_key TEXT NOT NULL,counter INTEGER NOT NULL,transports TEXT NOT NULL DEFAULT '[]',created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS passkeys_profile ON passkeys(profile_id);
CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES profiles(id),expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires);
CREATE TABLE IF NOT EXISTS webauthn_flows(flow_hash TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('create','enroll','login')),challenge TEXT NOT NULL,profile_id TEXT,name TEXT,expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS webauthn_flows_expiry ON webauthn_flows(expires);
