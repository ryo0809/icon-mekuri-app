CREATE TABLE slack_preferences(owner TEXT PRIMARY KEY REFERENCES app_users(id),zone TEXT NOT NULL DEFAULT 'Asia/Tokyo',
 clock TEXT NOT NULL DEFAULT '00:00',epoch INTEGER NOT NULL DEFAULT 0);
CREATE TABLE slack_times(owner TEXT NOT NULL REFERENCES app_users(id),day TEXT NOT NULL,clock TEXT NOT NULL,PRIMARY KEY(owner,day));
CREATE TABLE slack_links(owner TEXT PRIMARY KEY REFERENCES app_users(id),team TEXT NOT NULL,member TEXT NOT NULL,
 name TEXT NOT NULL,secret TEXT NOT NULL,rev TEXT NOT NULL,UNIQUE(team,member));
CREATE TABLE slack_attempts(state TEXT PRIMARY KEY,owner TEXT NOT NULL UNIQUE REFERENCES app_users(id),epoch INTEGER NOT NULL,expires INTEGER NOT NULL);
ALTER TABLE deliveries ADD COLUMN retry_at INTEGER;
CREATE INDEX delivery_results ON deliveries(owner,status,day);
