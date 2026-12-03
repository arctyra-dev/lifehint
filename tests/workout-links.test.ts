import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { workoutCreateSchema, workoutExerciseSchema } from "../src/domain/workouts";

const exercise = { name: "Syntetisk øvelse", description: "Egen utførelsesbeskrivelse" };

describe("personal workout guidance links", () => {
  it("accepts absolute HTTP(S) links, trims only surrounding whitespace and preserves encoded text", () => {
    for (const guidanceUrl of [
      "https://www.youtube.com/watch?v=synthetic_example&t=30s",
      "https://www.instagram.com/reel/synthetic_example/",
      "http://example.test/guide",
      "HTTPS://Example.test/Guide%2FOne?q=two%20words#Step%2f2",
    ]) {
      expect(workoutExerciseSchema.parse({ ...exercise, guidanceUrl: `  ${guidanceUrl}\n` })).toEqual({ ...exercise, guidanceUrl });
    }
  });

  it("rejects blank, relative, executable, credential-bearing and malformed links", () => {
    for (const guidanceUrl of [
      "", " \n ", "/guide", "//example.test/guide", "example.test/guide",
      "javascript:alert(1)", "data:text/html,guide", "ftp://example.test/guide",
      "https:example.test/guide", "https:///", "http://", "https://?guide",
      "https://user@example.test/guide", "https://user:password@example.test/guide",
      "https://user%40name@example.test/guide", "https://example.test/a b",
      "https://example.test/a\nb", "https://example.test/a\tb", "https://example.test/a\u0000b",
    ]) {
      expect(workoutExerciseSchema.safeParse({ ...exercise, guidanceUrl }).success, guidanceUrl).toBe(false);
    }
    for (const guidanceUrl of [null, 12, {}, []]) expect(workoutExerciseSchema.safeParse({ ...exercise, guidanceUrl }).success).toBe(false);
  });

  it("enforces the link length after trimming without truncation", () => {
    const guidanceUrl = `https://example.test/${"a".repeat(2048 - "https://example.test/".length)}`;
    expect(workoutExerciseSchema.parse({ ...exercise, guidanceUrl: ` ${guidanceUrl} ` })).toEqual({ ...exercise, guidanceUrl });
    expect(workoutExerciseSchema.safeParse({ ...exercise, guidanceUrl: `${guidanceUrl}a` }).success).toBe(false);
  });

  it("leaves old exercise JSON and create fingerprints unchanged when no link was supplied", () => {
    const input = { name: "Syntetisk økt", exercises: [exercise], requestId: "53e7ab62-9829-4511-b43b-d6bc209a4b47" };
    const parsed = workoutCreateSchema.parse(input);
    expect(parsed.exercises[0]).not.toHaveProperty("guidanceUrl");
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(input));
    const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    expect(hash(parsed)).toBe(hash(input));
  });

  it("accepts the link in every supported session format without changing the planned quantities", () => {
    for (const format of [undefined, { type: "standard" }, { type: "amrap", durationSeconds: 600 }, { type: "intervals", workSeconds: 30, restSeconds: 0 }]) {
      const linked = { ...exercise, guidanceUrl: "https://example.test/synthetic-guide", repetitionMode: "to_failure" };
      const parsed = workoutCreateSchema.parse({ name: "Syntetisk økt", exercises: [linked], format, requestId: crypto.randomUUID() });
      expect(parsed.exercises).toEqual([linked]);
      expect(parsed.format).toEqual(format);
    }
  });
});
