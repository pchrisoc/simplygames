-- ONE-TIME destructive maintenance. Run manually against the simplygames D1 database ONLY.
-- Deletes ALL accounts (including passkey users), sessions, scores, chat, friends, suggestions.
-- Do not execute on every deploy. Does not touch games.json or other databases.
-- Requires current schema.sql to have been applied first.
DELETE FROM webauthn_flows;
DELETE FROM auth_sessions;
DELETE FROM passkeys;
DELETE FROM score_event_sources;
DELETE FROM score_events;
DELETE FROM scores;
DELETE FROM social_messages;
DELETE FROM shared_bests;
DELETE FROM friendships;
DELETE FROM friend_request_events;
DELETE FROM game_suggestions;
DELETE FROM profile_usernames;
DELETE FROM profiles;
SELECT COUNT(*) AS remaining_users FROM profiles;
