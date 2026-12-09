-- Friend requests and mutual friendships, without modifying existing profiles.
CREATE TABLE IF NOT EXISTS friendships(profile_a TEXT NOT NULL REFERENCES profiles(id),profile_b TEXT NOT NULL REFERENCES profiles(id),requested_by TEXT NOT NULL REFERENCES profiles(id),status TEXT NOT NULL CHECK(status IN ('pending','accepted')),created TEXT NOT NULL,PRIMARY KEY(profile_a,profile_b),CHECK(profile_a<profile_b),CHECK(requested_by IN (profile_a,profile_b)));
CREATE INDEX IF NOT EXISTS friendships_b ON friendships(profile_b,status);
CREATE TABLE IF NOT EXISTS friend_request_events(id INTEGER PRIMARY KEY AUTOINCREMENT,profile_id TEXT NOT NULL REFERENCES profiles(id),created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS friend_request_events_sender ON friend_request_events(profile_id,created);
