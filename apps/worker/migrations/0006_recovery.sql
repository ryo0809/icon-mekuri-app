CREATE INDEX fingerprints_band_1 ON fingerprints(substr(signature,1,11));
CREATE INDEX fingerprints_band_12 ON fingerprints(substr(signature,12,11));
CREATE INDEX fingerprints_band_23 ON fingerprints(substr(signature,23,11));
CREATE INDEX fingerprints_band_34 ON fingerprints(substr(signature,34,11));
CREATE INDEX fingerprints_band_45 ON fingerprints(substr(signature,45,10));
CREATE INDEX fingerprints_band_55 ON fingerprints(substr(signature,55,10));
CREATE TABLE schedule_dirty(owner TEXT PRIMARY KEY, ticket TEXT NOT NULL);
CREATE TRIGGER dirty_slack_links_insert AFTER INSERT ON slack_links BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_links_update AFTER UPDATE ON slack_links BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_links_delete AFTER DELETE ON slack_links BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (OLD.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_preferences_update AFTER UPDATE OF zone,clock ON slack_preferences BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_times_insert AFTER INSERT ON slack_times BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_times_update AFTER UPDATE ON slack_times BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_slack_times_delete AFTER DELETE ON slack_times BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (OLD.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
CREATE TRIGGER dirty_months_insert AFTER INSERT ON months BEGIN
  INSERT INTO schedule_dirty(owner,ticket) VALUES (NEW.owner,lower(hex(randomblob(16))))
  ON CONFLICT(owner) DO UPDATE SET ticket=excluded.ticket;
END;
