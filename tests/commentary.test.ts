import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setImmediate } from "node:timers/promises";
import { commentaryPlugin } from "../src/goal-announcer";
import { createCommentator } from "../headless/commentator";
import type { Room } from "../src/types/haxball-api";

const red = { id: 1, name: "Rex", team: 1, admin: false };
const blue = { ...red, id: 2, name: "Bo", team: 2 };

function match(quip?: Window["matchQuip"]) {
  Object.assign(globalThis, { window: { matchQuip: quip } });
  const messages: string[] = [];
  const ball = { x: 0, y: 100, xspeed: 5, yspeed: 0, radius: 10 };
  const discs = [null, { ...ball, y: 0, radius: 15 }, { ...ball, x: 34, y: 0, radius: 15, xspeed: 0 }];
  const plugin = commentaryPlugin({
    sendAnnouncement: message => messages.push(message),
    getPlayerList: () => [red, blue],
    getDiscProperties: () => ball,
    getPlayerDiscProperties: id => discs[id],
  } as unknown as Room);
  plugin.onStadiumChange("SpaceBounce", null);
  return { plugin, messages, ball, discs };
}

test("offline goals, deflections and reset without stale credit", async () => {
  const { plugin, messages, ball } = match();
  plugin.onPlayerBallKick(red);
  plugin.onTeamGoal(1);
  await setImmediate();
  plugin.onPositionsReset();
  plugin.onTeamGoal(2);
  await setImmediate();
  plugin.onPositionsReset();
  plugin.onPlayerBallKick(red);
  Object.assign(ball, { x: 59, y: 0 });
  plugin.onGameTick();
  plugin.onTeamGoal(1);
  await setImmediate();
  assert.match(messages[0], /^Rex scores! — .+/);
  assert.match(messages[1], /^Blue scores!/);
  assert.match(messages[2], /^Bo scores an own goal!/);
});

test("SpaceBounce rebound wide, cooldown and goal priority", async () => {
  const { plugin, messages, ball } = match(async play => play);
  for (const y of [0, 100, 105]) {
    plugin.onPlayerBallKick(red);
    Object.assign(ball, { x: 535, y, xspeed: 5 });
    plugin.onGameTick();
    Object.assign(ball, { x: 540, xspeed: -5 });
    plugin.onGameTick();
    await setImmediate();
    assert.equal(messages.length, y ? 1 : 0);
  }
  plugin.onTeamGoal(1);
  await setImmediate();
  assert.deepEqual(messages, ["Rex just wide! — miss", "Rex scores! — goal"]);
});

test("hard hit uses incoming velocity and skips gentle contact", async () => {
  for (const speed of [1, 5]) {
    const { plugin, messages, discs } = match(async play => play);
    discs[1].xspeed = speed;
    discs[2].x = 30 + speed;
    plugin.onGameTick();
    discs[1] = { ...discs[1], x: speed, xspeed: 0 };
    discs[2] = { ...discs[2], xspeed: speed };
    plugin.onGameTick();
    await setImmediate();
    assert.deepEqual(messages, speed === 1 ? [] : ["Rex bumps Bo — foul"]);
  }
});

test("late replies cannot spill into a new match", async () => {
  const { plugin, messages } = match(async () => "Too late");
  plugin.onTeamGoal(1);
  plugin.onGameStop(null);
  await setImmediate();
  assert.deepEqual(messages, []);
});

test("LM Studio discovery, completion, malformed output, timeout and backoff", async t => {
  let calls = 0;
  const server = createServer(async (req, res) => {
    calls++;
    if (req.url === "/v1/models") return res.end('{"data":[{"id":"embed"},{"id":"local"}]}');
    assert.equal(req.url, "/v1/chat/completions");
    let body = "";
    for await (const chunk of req) body += chunk;
    assert.equal(JSON.parse(body).model, "local");
    assert.ok(!body.includes("Rex"));
    if (calls === 4) return;
    const content = calls === 2 ? "What a strike!" : "two\nlines";
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const quip = createCommentator({ LM_STUDIO_URL: "http://127.0.0.1:" + address.port + "/v1" });
  assert.equal(await quip("goal"), "What a strike!");
  assert.equal(await quip("miss"), null);
  assert.equal(await quip("foul"), null);
  assert.equal(await quip("ownGoal"), null);
  assert.equal(calls, 4);
});

test("unreachable model still produces one built-in own-goal line", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>(resolve => server.close(() => resolve()));
  const quip = createCommentator({ LM_STUDIO_URL: "http://127.0.0.1:" + address.port + "/v1" });
  const result = quip("ownGoal");
  const { plugin, messages } = match(() => result);
  plugin.onPlayerBallKick(red);
  plugin.onTeamGoal(2);
  assert.equal(await result, null);
  await setImmediate();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^Rex scores an own goal! — .+/);
});
