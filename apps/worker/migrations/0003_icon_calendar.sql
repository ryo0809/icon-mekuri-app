CREATE TABLE images (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES app_users(id), bytes INTEGER NOT NULL,
 ready INTEGER NOT NULL DEFAULT 0, UNIQUE(owner,id)
);
CREATE INDEX images_by_owner ON images(owner);
CREATE TABLE fingerprints (
 seq INTEGER PRIMARY KEY, hash TEXT NOT NULL UNIQUE, signature TEXT NOT NULL, colors TEXT NOT NULL
);
CREATE TABLE revisions (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, month TEXT NOT NULL, theme TEXT NOT NULL,
 source TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('current','preview','archived','discarded')),
 base_version INTEGER NOT NULL, FOREIGN KEY(owner,source) REFERENCES images(owner,id)
);
CREATE UNIQUE INDEX current_month ON revisions(owner,month) WHERE status='current';
CREATE UNIQUE INDEX pending_month ON revisions(owner,month) WHERE status='preview';
CREATE TABLE months (owner TEXT NOT NULL REFERENCES app_users(id), month TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,month));
CREATE TABLE days (owner TEXT NOT NULL, day TEXT NOT NULL, image TEXT, approved TEXT,
 PRIMARY KEY(owner,day), FOREIGN KEY(owner,image) REFERENCES images(owner,id),
 CHECK(approved IS NULL OR approved=image));
CREATE TABLE jobs (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, day TEXT NOT NULL, revision TEXT NOT NULL REFERENCES revisions(id),
 kind TEXT NOT NULL CHECK(kind IN ('initial','daily','preview')), base_image TEXT, image TEXT,
 state TEXT NOT NULL DEFAULT 'queued', reason TEXT, due INTEGER NOT NULL DEFAULT 0,
 lease TEXT, attempts INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(owner,image) REFERENCES images(owner,id)
);
CREATE INDEX jobs_by_date ON jobs(owner,day,revision);
CREATE INDEX jobs_due ON jobs(state,due);
CREATE UNIQUE INDEX single_candidate ON jobs(owner,day,revision) WHERE state NOT IN ('discarded','applied');
CREATE TABLE usage (date TEXT PRIMARY KEY, neurons INTEGER DEFAULT 0, writes INTEGER DEFAULT 0, reads INTEGER DEFAULT 0);
CREATE TABLE deliveries (owner TEXT NOT NULL REFERENCES app_users(id), day TEXT NOT NULL, scheduled INTEGER NOT NULL,
 status TEXT NOT NULL, reason TEXT, image TEXT, finished INTEGER, PRIMARY KEY(owner,day),
 FOREIGN KEY(owner,image) REFERENCES images(owner,id));
