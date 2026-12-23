# haxball-maps

Install packages:

```shell
yarn
```

Run headless server:

```shell
yarn server
```

## Match commentary

With Node 20.6+ and dependencies installed, load a chat model in LM Studio,
start its local API server on the same machine and run `yarn server`.
The host tries the first non-embedding model listed by the server.
To choose a model explicitly, use its identifier, for example in Bash

```sh
LM_STUDIO_MODEL="your-model-id" yarn server
```

Optional environment variables include `LM_STUDIO_URL` (defaults to
`http://127.0.0.1:1234/v1`) and `LM_STUDIO_API_KEY` for authenticated servers.
The Node host sends a fixed prompt for the play. Player names are added in
the room and the key stays on the host. Model replies appear in room chat.

If the server is offline, busy or takes over 2.5 seconds, the plugin uses
built-in jokes. After a connection or API failure it waits 30 seconds before
trying again on a new play. The browser-only build always uses built-in lines.

Goals and own goals use the last observed touch or kick. Hard collisions
between opponents are estimated from their approach speed and contact.
These are jokes only and have no effect on play. Near misses require a kick
followed by a rebound just wide of the opposing goal within 120 ticks on
Classic, Power Classic, SpaceBounce, Nitro Big or Futsal. Other stadiums
skip miss calls. Non-scoring comments have an eight-second cooldown.

Run the simulated room and local HTTP tests with
`node --import tsx --test tests/commentary.test.ts`.
