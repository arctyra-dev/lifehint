import { describe, expect, it } from "vitest";
import { assertTestDatabase } from "../scripts/local";
describe("isolated test database guard", () => {
  it("allows only the designated LifeHint test port on loopback", () => { expect(() => assertTestDatabase("postgresql://postgres:postgres@127.0.0.1:55332/postgres")).not.toThrow(); });
  it.each(["postgresql://postgres:postgres@127.0.0.1:55322/postgres", "postgresql://postgres:postgres@127.0.0.1:54322/postgres", "postgresql://postgres:postgres@example.org:55332/postgres", "postgresql://postgres:postgres@127.0.0.1:55332/other"])("rejects non-test databases: %s", url => { expect(() => assertTestDatabase(url)).toThrow(/isolated local test/); });
});
