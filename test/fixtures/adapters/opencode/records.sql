-- Build the native SQLite fixture from this SQL. Timestamps are epoch
-- milliseconds for 2026-12-01T10:00:00Z plus the offset in each row's second.
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE session_message (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  seq INTEGER NOT NULL,
  time_created INTEGER NOT NULL,
  data TEXT NOT NULL
);
INSERT INTO session_v2 VALUES ('fixture-main', NULL, '<repo>');
INSERT INTO session_message VALUES
  ('msg-injected', 'fixture-main', 'synthetic', 1, 1796119201000,
   '{"time":{"created":1796119201000},"description":"Loaded AGENTS.md","text":"Fixture guidance."}'),
  ('msg-person', 'fixture-main', 'user', 2, 1796119202000,
   '{"time":{"created":1796119202000},"text":"@wl-plan Trim names","files":[]}'),
  ('msg-split', 'fixture-main', 'assistant', 3, 1796119203000,
   '{"time":{"created":1796119203000,"completed":1796119205000},"agent":"build","model":{"id":"fixture-model","providerID":"fixture"},"cost":0,"tokens":{"input":10,"output":5,"reasoning":0,"cache":{"read":2,"write":1}},"content":[{"type":"tool","id":"call-1","name":"read","state":{"status":"completed","input":{"path":"fixture.txt"},"content":[{"type":"text","text":"fixture output"}]},"time":{"created":1796119203000,"ran":1796119203000,"completed":1796119204000}},{"type":"text","text":"Spec ready.","time":{"created":1796119205000}}]}');
INSERT INTO session_v2 VALUES ('fixture-sub', 'fixture-main', '<repo>');
INSERT INTO session_message VALUES
  ('msg-sub-person', 'fixture-sub', 'user', 1, 1796119206000,
   '{"time":{"created":1796119206000},"text":"You are a subagent spawned by another session. Read the fixture."}'),
  ('msg-sub-reply', 'fixture-sub', 'assistant', 2, 1796119207000,
   '{"time":{"created":1796119207000},"agent":"general","model":{"id":"fixture-model","providerID":"fixture"},"cost":0,"tokens":{"input":4,"output":4,"reasoning":0,"cache":{"read":0,"write":0}},"content":[{"type":"text","text":"Done.","time":{"created":1796119207000}}]}');
