-- Unique, case-insensitive public usernames, separate from immutable account IDs.
CREATE TABLE IF NOT EXISTS profile_usernames(profile_id TEXT PRIMARY KEY REFERENCES profiles(id),username TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(username) BETWEEN 2 AND 32 AND username NOT GLOB '*[^a-zA-Z0-9_.-]*'));
-- Preserve unambiguous existing names; members with duplicate or unsupported names choose a handle.
INSERT OR IGNORE INTO profile_usernames(profile_id,username)
SELECT p.id,p.name FROM profiles p
WHERE length(p.name) BETWEEN 2 AND 32 AND p.name NOT GLOB '*[^a-zA-Z0-9_.-]*'
AND (SELECT COUNT(*) FROM profiles q WHERE q.name=p.name COLLATE NOCASE)=1
AND NOT EXISTS(SELECT 1 FROM profile_usernames u WHERE u.profile_id=p.id);
