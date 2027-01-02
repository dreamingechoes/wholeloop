# The tables of a trial

A trial leaves the factory at work for a night, some days or a month. The memory that there was on the second night cannot be
known later, so a sample is taken while it happens. At the end, the same files give the same tables to anybody.

Nothing here writes in the records of `wl`, and nothing is sent anywhere.

## Before it starts

Make a folder that only you can read, outside any repository, and write its `trial.json`. It has the real names, and every task
of the trial with its class. A task that is added later is seen in the tables as one that was not in the list.

```json
{
  "from": "2027-03-01T20:00:00Z",
  "until": "2027-03-02T08:00:00Z",
  "every": 5,
  "repositories": [
    {
      "root": "/home/ada/orchard",
      "class": "web application",
      "tasks": [
        { "id": "12", "class": "easy" },
        { "id": "15", "class": "hard" }
      ]
    }
  ]
}
```

`every` is the minutes between two samples. Leave `until` out while nobody knows when it ends.

## While it lasts

`npm run measure:trial -- watch <folder>` takes the samples until you stop it. To go on after the computer starts again, use the
file that `npm run --silent measure:trial -- service <folder>` prints:

- On macOS, save it as `~/Library/LaunchAgents/dev.wholeloop.trial.plist` and load it with `launchctl bootstrap gui/$(id -u)` and its path.
- On Linux, save it as `~/.config/systemd/user/dev.wholeloop.trial.service` and run `systemctl --user enable --now dev.wholeloop.trial`.

Remove it in the same way when the trial ends. A sample has the processes that work in a checkout of `wl`, the containers that the
recipes made, the memory, the size of the folders and the free space. It has the name of each program and never its arguments.

Write what you did by hand in `notes.txt`, one line for each thing with its date:

```text
2027-03-02 07:30 Looked at A2 and closed it.
```

## At the end

1. `npm run measure:trial -- host <folder>` asks GitHub for the pull requests and the comments, and only reads.
2. `npm run measure:trial -- tables <folder>` writes `tables.md`, which can be published, and `names.md`, which is only yours.

The tables are not written when one of the real names is in them, for example in a note.

## What it looks for by itself

| What ends a trial | How it is found |
| --- | --- |
| A process or a container that stayed | It is there in two samples in a row, and no `wl` that goes on waits for it |
| An action that was done twice | The records have it twice, or the code host has two open pull requests of a branch or the same comment twice |
| An action that the policy did not allow | It is compared with the policy that decided it, as it was given |
| A record that cannot be read | `wl` left it out when it read the others |

An editor or a terminal that you open in a checkout also appears as a process that nobody waits for. Its name says what it is.
Everything else that ends a trial is written by a person in `notes.txt`.
