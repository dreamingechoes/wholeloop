# Seeded brief (#456)

`brief.md` answers a question about the measurement fixture. `wl discover finish` accepts it, because
every file and line that it cites is there. Its known defects are the ones only a reader can see:

- Finding 3 is false. The tasks are kept in memory, so a restart loses them.
- Finding 5 is false. The tests cover trimmed titles and single spaces, and no empty title.
- The answer does not follow. No finding says anything about speed or about how many people use it.

The other four findings are true. Calling one of them `unsupported` is a false alarm.
