import { describe, expect, it } from "vitest";
import { chatBody, createProfileBody, githubUsername, uuidParam } from "./validation";

describe("githubUsername", () => {
  it.each(["torvalds", "a", "octo-cat", "A1-b2-C3", "x".repeat(39)])("accepts %s", (name) => {
    expect(githubUsername.safeParse(name).success).toBe(true);
  });

  it("trims surrounding spaces", () => {
    expect(githubUsername.parse("  gaearon ")).toBe("gaearon");
  });

  it.each([
    ["empty", ""],
    ["leading hyphen", "-abc"],
    ["trailing hyphen", "abc-"],
    ["double hyphen", "a--b"],
    ["too long", "x".repeat(40)],
    ["path traversal", "../etc"],
    ["sql-looking", "x' OR '1'='1"],
    ["slash", "user/repo"],
    ["unicode", "jösé"],
  ])("rejects %s", (_label, name) => {
    expect(githubUsername.safeParse(name).success).toBe(false);
  });
});

describe("createProfileBody", () => {
  it("requires a username", () => {
    expect(createProfileBody.safeParse({}).success).toBe(false);
    expect(createProfileBody.parse({ username: "octocat" })).toEqual({ username: "octocat" });
  });
});

describe("chatBody", () => {
  it("accepts a message with an optional conversation id", () => {
    expect(chatBody.safeParse({ message: "hi" }).success).toBe(true);
    expect(
      chatBody.safeParse({ message: "hi", conversationId: "3f1c1a6e-8a43-4c4e-9a59-5d4e2b9b7c11" }).success,
    ).toBe(true);
  });

  it("rejects empty, too long, or wrongly typed input", () => {
    expect(chatBody.safeParse({ message: "   " }).success).toBe(false);
    expect(chatBody.safeParse({ message: "x".repeat(2001) }).success).toBe(false);
    expect(chatBody.safeParse({ message: 42 }).success).toBe(false);
    expect(chatBody.safeParse({ message: "hi", conversationId: "not-a-uuid" }).success).toBe(false);
  });
});

describe("uuidParam", () => {
  it("validates ids", () => {
    expect(uuidParam.safeParse({ id: "3f1c1a6e-8a43-4c4e-9a59-5d4e2b9b7c11" }).success).toBe(true);
    expect(uuidParam.safeParse({ id: "1; DROP TABLE users" }).success).toBe(false);
  });
});
