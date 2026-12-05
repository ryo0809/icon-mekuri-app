-- Existing local jobs keep their original offline generator.
ALTER TABLE jobs ADD COLUMN cloud_edit INTEGER NOT NULL DEFAULT 0 CHECK(cloud_edit IN (0,1));
