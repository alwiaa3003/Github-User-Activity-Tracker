import { describe, expect, it, vi } from "vitest";
import { createProfileBody } from "@/lib/validation";
import { enforceRateLimit, errorResponse, HttpError, parseBody, route } from "./http";

function jsonRequest(body: string): Request {
  return new Request("http://localhost/api/x", { method: "POST", body });
}

describe("parseBody", () => {
  it("returns validated data", async () => {
    await expect(parseBody(jsonRequest('{"username":"octocat"}'), createProfileBody)).resolves.toEqual({
      username: "octocat",
    });
  });

  it("rejects invalid JSON, invalid fields and huge bodies with an HttpError", async () => {
    await expect(parseBody(jsonRequest("{nope"), createProfileBody)).rejects.toMatchObject({
      status: 400,
      code: "invalid_json",
    });
    await expect(parseBody(jsonRequest('{"username":"-bad-"}'), createProfileBody)).rejects.toMatchObject({
      status: 400,
      code: "invalid_input",
    });
    await expect(
      parseBody(jsonRequest(JSON.stringify({ username: "x".repeat(20_000) })), createProfileBody),
    ).rejects.toMatchObject({ status: 413 });
  });
});

describe("errorResponse / route", () => {
  it("maps HttpError to its status and a JSON body", async () => {
    const res = errorResponse(new HttpError(404, "Not here", "not_found"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "Not here" } });
  });

  it("hides unknown error details behind a generic 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = route(async () => {
      throw new Error("db password is hunter2");
    });
    const res = await handler(new Request("http://localhost"), {});
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
    spy.mockRestore();
  });
});

describe("enforceRateLimit", () => {
  it("throws a 429 with Retry-After once the bucket is used up", () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 10; i++) enforceRateLimit("github", key);
    try {
      enforceRateLimit("github", key);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(429);
      expect((err as HttpError).headers["Retry-After"]).toMatch(/^\d+$/);
    }
  });
});
