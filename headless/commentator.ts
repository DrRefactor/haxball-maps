import type { Play } from "../src/goal-announcer";

const prompts: Record<Play, string> = {
  goal: "Celebrate a brilliant goal and congratulate the scorer.",
  ownGoal: "Gently roast a player for scoring in their own net.",
  miss: "Tease the shooter for narrowly missing the goal.",
  foul: "Joke about a big collision between opponents. No actual penalty.",
};

export function createCommentator(env = process.env) {
  const base = (env.LM_STUDIO_URL || "http://127.0.0.1:1234/v1").replace(/\/+$/, "");
  const headers = { "Content-Type": "application/json" };
  if (env.LM_STUDIO_API_KEY) headers["Authorization"] = "Bearer " + env.LM_STUDIO_API_KEY;
  let model = env.LM_STUDIO_MODEL;
  let retryAt = 0;
  let busy = false;

  // This binding is callable from the page. Only accept predefined plays.
  return async (play: Play): Promise<string | null> => {
    if (typeof play !== "string" || !Object.hasOwn(prompts, play) ||
        busy || Date.now() < retryAt) return null;
    busy = true;
    const options = { headers, signal: AbortSignal.timeout(2500), redirect: "error" as const };
    try {
      if (!model) {
        const list = await fetch(base + "/models", options);
        if (!list.ok) throw new Error();
        model = (await list.json()).data.find(
          m => typeof m.id === "string" && !/embed/i.test(m.id)
        )?.id;
        if (!model) throw new Error();
      }
      const result = await fetch(base + "/chat/completions", {
        ...options,
        method: "POST",
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: "You're a witty HaxBall commentator. Give one short English punchline under 90 characters. Keep it friendly and PG. Joke about the play only. No names, scores, quotes, insults or labels." },
            { role: "user", content: prompts[play] },
          ],
          temperature: 0.9,
          max_tokens: 48,
        }),
      });
      if (!result.ok) throw new Error();
      const line = (await result.json()).choices[0].message.content.trim();
      if (!line || line.length > 100 || /[\r\n<>]/.test(line)) return null;
      return line;
    } catch {
      model = env.LM_STUDIO_MODEL;
      retryAt = Date.now() + 30000;
      return null;
    } finally {
      busy = false;
    }
  };
}
