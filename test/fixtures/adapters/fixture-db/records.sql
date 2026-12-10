CREATE TABLE entries (session TEXT, at TEXT, payload TEXT);
INSERT INTO entries VALUES
  ('fixture-main', '2026-12-01T10:00:01.000Z', '{"at":"2026-12-01T10:00:01.000Z","role":"other"}'),
  ('fixture-main', '2026-12-01T10:00:02.000Z', '{"at":"2026-12-01T10:00:02.000Z","role":"person","skill":"wl-plan"}'),
  ('fixture-main', '2026-12-01T10:00:03.000Z', '{"at":"2026-12-01T10:00:03.000Z","role":"agent","message":"split"}'),
  ('fixture-main', '2026-12-01T10:00:04.000Z', '{"at":"2026-12-01T10:00:04.000Z","role":"other"}'),
  ('fixture-main', '2026-12-01T10:00:05.000Z', '{"at":"2026-12-01T10:00:05.000Z","role":"agent","message":"split"}'),
  ('fixture-main', '2026-12-01T10:00:06.000Z', '{"at":"2026-12-01T10:00:06.000Z","role":"other","subagent":true,"subagentId":"reviewer"}'),
  ('fixture-main', '2026-12-01T10:00:07.000Z', '{"at":"2026-12-01T10:00:07.000Z","role":"agent","subagent":true,"subagentId":"reviewer"}');
