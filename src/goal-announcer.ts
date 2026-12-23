import type { DiscProperties as Disc, Player } from "./types/haxball-api";
import type { Plugin } from "./utils/plugin";
import { discsDistance } from "./utils/geometry";
import { TEAM } from "./constants";

const lines = {
  goal: [
    "What a finish! The keeper's still looking for the replay.",
    "Top class! Even the other team nearly clapped.",
    "Beautiful strike! Someone frame that screenshot.",
  ],
  ownGoal: [
    "Clinical finish. Tiny issue with the direction.",
    "The other team would like to renew your contract.",
    "Great shot! Now rotate the monitor 180 degrees.",
  ],
  miss: [
    "The post would like a little personal space.",
    "Three points if we switch sports right now.",
    "Somewhere in orbit, a satellite just ducked.",
  ],
  foul: [
    "That's one way to request a shirt swap.",
    "The ball was available for contact too.",
    "Air traffic control would like a word.",
  ],
};
export type Play = keyof typeof lines;

declare global {
  interface Window {
    matchQuip?: (play: Play) => Promise<string | null>;
  }
}

// Distance from midfield to the goal line and half the opening height.
const goals = new Map([
  ["Classic", { x: 370, half: 64 }],
  ["Power Classic", { x: 370, half: 64 }],
  ["SpaceBounce", { x: 550, half: 80 }],
  ["Nitro Big", { x: 550, half: 80 }],
  ["Futsal", { x: 674, half: 80 }],
]);

type Runner = { player: Player; disc: Disc };

// Use velocities before impact. After a bounce the victim can be moving faster.
function impact(a: Runner, b: Runner, previous: Map<number, Disc>) {
  const p = previous.get(a.player.id);
  const q = previous.get(b.player.id);
  if (!p || !q || a.player.team === b.player.team ||
      discsDistance(a.disc, b.disc) > a.disc.radius + b.disc.radius + 0.5) return;
  const distance = discsDistance(p, q);
  if (distance <= p.radius + q.radius) return;
  const dx = (q.x - p.x) / distance;
  const dy = (q.y - p.y) / distance;
  const incoming = p.xspeed * dx + p.yspeed * dy;
  const opposing = -q.xspeed * dx - q.yspeed * dy;
  if (incoming + opposing < 3) return;
  return incoming >= opposing ? [a.player, b.player] : [b.player, a.player];
}

export const commentaryPlugin: Plugin = room => {
  let previous = new Map<number, Disc>();
  let lastTouch: Player | undefined;
  let shot: Player | undefined;
  let shotTicks = 0;
  let goal = goals.get("Classic");
  let towardGoal = false;
  let quietUntil = 0;
  let generation = 0;
  let afterGoal = false;

  async function announce(play: Play, label: string) {
    const goal = play === "goal" || play === "ownGoal";
    if (!goal && Date.now() < quietUntil) return;
    quietUntil = Date.now() + 8000;
    const current = ++generation;
    const pool = lines[play];
    const fallback = pool[Math.floor(Math.random() * pool.length)];
    let line: string;
    try {
      line = (await window.matchQuip?.(play)) || fallback;
    } catch {
      line = fallback;
    }
    if (current !== generation) return;
    const color = goal ? (play === "goal" ? 0x00ff00 : 0xff0000) : 0xffcc66;
    room.sendAnnouncement(label + " — " + line, undefined, color,
      goal ? "bold" : "normal", goal ? 2 : 0);
  }

  function clearPlay() {
    previous.clear();
    lastTouch = shot = undefined;
    afterGoal = false;
  }

  function reset() {
    clearPlay();
    generation++;
    quietUntil = 0;
  }

  return {
    onStadiumChange(name) {
      goal = goals.get(name);
      reset();
    },
    onGameStart: reset,
    onGameStop: reset,
    onPositionsReset: clearPlay,
    onPlayerBallKick(player) {
      lastTouch = shot = player;
      shotTicks = 120;
      towardGoal = false;
    },
    onTeamGoal(team) {
      const scorer = lastTouch;
      clearPlay();
      afterGoal = true;
      if (!scorer) {
        void announce("goal", team === TEAM.RED ? "Red scores!" : "Blue scores!");
      } else if (scorer.team === team) {
        void announce("goal", scorer.name + " scores!");
      } else {
        void announce("ownGoal", scorer.name + " scores an own goal!");
      }
    },
    onGameTick() {
      if (afterGoal) return;
      const ball = room.getDiscProperties(0);
      if (!ball) return;
      const runners: Runner[] = [];
      const next = new Map<number, Disc>();
      for (const player of room.getPlayerList()) {
        if (player.team !== TEAM.RED && player.team !== TEAM.BLUE) continue;
        const disc = room.getPlayerDiscProperties(player.id);
        if (!disc) continue;
        if (discsDistance(disc, ball) <= disc.radius + ball.radius + 0.1) {
          lastTouch = player;
          if (shot?.id !== player.id) shot = undefined;
        }
        const runner = { player, disc };
        for (const other of runners) {
          const hit = impact(runner, other, previous);
          if (hit) void announce("foul", hit[0].name + " bumps " + hit[1].name);
        }
        runners.push(runner);
        next.set(player.id, disc);
      }
      previous = next;

      // A near miss requires a shot reversing at the attacking end.
      if (!goal || !shot) return;
      const direction = shot.team === TEAM.RED ? 1 : -1;
      const wide = Math.abs(ball.y) - goal.half;
      const speed = direction * ball.xspeed;
      if (--shotTicks <= 0) {
        shot = undefined;
      } else if (towardGoal && speed < 0) {
        if (Math.abs(direction * ball.x - goal.x) <= ball.radius + 10 &&
            wide > 0 && wide <= 50) {
          void announce("miss", shot.name + " just wide!");
        }
        shot = undefined;
      }
      towardGoal = speed > 1;
    },
  };
};
