-- A failed optimistic write rolls back the whole D1 batch.
CREATE TABLE write_assertion (ok INTEGER NOT NULL CHECK(ok=1));
