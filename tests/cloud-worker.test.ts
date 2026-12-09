import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ schedule: vi.fn(), run: vi.fn() }));
vi.mock("@/worker/handlers", () => ({ handleJob: vi.fn() }));
vi.mock("@/worker/runtime", () => ({ queueDependencies: {}, runNextJob: mocks.run }));
vi.mock("@/worker/scheduler", () => ({ scheduleDueJobs: mocks.schedule }));
import { POST } from "../src/app/api/internal/worker/route";

describe("cloud worker boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("LIFEHINT_WORKER_SECRET", "synthetic-worker-test-secret");
  });
  it("rejects callers before scheduling or claiming jobs", async () => {
    const response = await POST(new Request("https://example.test/api/internal/worker", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("fails closed when configuration is missing", async () => {
    vi.stubEnv("LIFEHINT_WORKER_SECRET", "");
    const response = await POST(new Request("https://example.test", { method: "POST", headers: { authorization: "Bearer " } }));
    expect(response.status).toBe(401);
  });
  it("processes trusted queue work with an abort deadline", async () => {
    mocks.run.mockResolvedValue(true);
    const response = await POST(new Request("https://example.test", { method: "POST", headers: { authorization: "Bearer synthetic-worker-test-secret" } }));
    expect(await response.json()).toEqual({ processed: true });
    expect(mocks.schedule).toHaveBeenCalledOnce();
    expect(mocks.run.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
