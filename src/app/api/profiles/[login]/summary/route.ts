// POST /api/profiles/:login/summary -> streams a short AI summary (text/plain).
//
// We wait for the first chunk before sending headers, so problems that happen
// up front (AI not configured, rate limited) still return a proper JSON error
// with the right status. Problems after that end the stream with a note.
import { profileParams } from "@/lib/validation";
import { AiError, streamText } from "@/server/ai";
import { aiErrorToHttp } from "@/server/ai-http";
import { enforceRateLimit, HttpError, parseParams, route } from "@/server/http";
import { getDashboard } from "@/server/profiles-service";
import { buildSummaryPrompt, SUMMARY_SYSTEM } from "@/server/prompts";
import { requireUser } from "@/server/session";

type Ctx = RouteContext<"/api/profiles/[login]/summary">;

export const POST = route<Ctx>(async (req, ctx) => {
  const { user } = await requireUser(req);
  enforceRateLimit("ai", user.id);
  const { login } = parseParams(await ctx.params, profileParams);

  const data = await getDashboard(user.id, login);
  if (!data) throw new HttpError(404, `You are not tracking "${login}" yet.`, "not_tracked");
  if (data.events.length === 0) {
    return new Response(`${data.profile.login} has no public activity in the last 90 days, so there is nothing to summarise yet.`, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  let iterator: AsyncGenerator<string>;
  let first: IteratorResult<string>;
  try {
    iterator = await streamText({ system: SUMMARY_SYSTEM, prompt: buildSummaryPrompt(data), maxOutputTokens: 1024 });
    first = await iterator.next();
  } catch (err) {
    throw aiErrorToHttp(err);
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        if (!first.done) controller.enqueue(encoder.encode(first.value));
        for await (const text of iterator) controller.enqueue(encoder.encode(text));
      } catch (err) {
        const message = err instanceof AiError ? err.message : "The summary was interrupted.";
        controller.enqueue(encoder.encode(`\n\n[${message}]`));
      } finally {
        controller.close();
      }
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
});
