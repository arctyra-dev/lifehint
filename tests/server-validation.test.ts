import { describe,it,expect } from "vitest";
import { assertLocalDate,assertSameOrigin,assertTimeZone } from "../src/server/validation";

describe("server input guards",()=>{
  it("rejects impossible dates and future days without conflating local UTC date",()=>{
    expect(()=>assertLocalDate("2026-02-30","Europe/Oslo",new Date("2026-10-23T12:00:00Z"))).toThrow("Ugyldig dato");
    expect(()=>assertLocalDate("2026-10-24","Europe/Oslo",new Date("2026-10-23T12:00:00Z"))).toThrow("frem i tid");
    expect(()=>assertLocalDate("2026-10-24","Europe/Oslo",new Date("2026-10-23T22:30:00Z"))).not.toThrow();
    expect(()=>assertLocalDate("2026-01-01","Europe/Oslo",new Date("2026-10-23T12:00:00Z"))).not.toThrow();
  });
  it("rejects malformed calendar values and invalid zones",()=>{
    expect(()=>assertLocalDate("tomorrow","Europe/Oslo")).toThrow();
    expect(()=>assertLocalDate("2026-99-99","Europe/Oslo")).toThrow("Ugyldig dato");
    expect(()=>assertTimeZone("unknown/zone")).toThrow("tidssone");
    expect(()=>assertTimeZone("Europe/Oslo")).not.toThrow();
  });
  it("rejects cross-origin writes while allowing same-origin and CLI requests",()=>{
    expect(()=>assertSameOrigin(new Request("https://localhost:3008/api/day",{method:"PUT",headers:{origin:"https://evil.example"}}))).toThrow("avvist");
    expect(()=>assertSameOrigin(new Request("https://localhost:3008/api/day",{method:"PUT",headers:{origin:"https://localhost:3008"}}))).not.toThrow();
    expect(()=>assertSameOrigin(new Request("https://localhost:3008/api/day",{method:"PUT"}))).not.toThrow();
  });
});
