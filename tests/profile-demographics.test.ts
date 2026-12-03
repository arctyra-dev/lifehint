import { describe, expect, it } from "vitest";
import { ageOnDate, birthDateSchema, profileLocalDate, profilePatchSchema } from "../src/domain/profile-demographics";

describe("optional synthetic profile demographics", () => {
  it("accepts real leap dates but rejects impossible, partial and year-zero dates", () => {
    for (const date of ["2000-02-29", "2024-02-29", "0001-01-01"]) expect(birthDateSchema.parse(date)).toBe(date);
    for (const date of ["1900-02-29", "2025-02-29", "2000-04-31", "0000-01-01", "2000-1-01", "2000", ""]) expect(birthDateSchema.safeParse(date).success).toBe(false);
  });
  it("keeps omission and explicit clearing distinct and never infers a sex", () => {
    expect(profilePatchSchema.parse({ displayName: "Syntetisk navn" })).toEqual({ displayName: "Syntetisk navn" });
    expect(profilePatchSchema.parse({ birthDate: null, biologicalSex: null })).toEqual({ birthDate: null, biologicalSex: null });
    for (const biologicalSex of ["female", "male"]) expect(profilePatchSchema.parse({ biologicalSex })).toEqual({ biologicalSex });
    expect(profilePatchSchema.safeParse({ biologicalSex: "intersex" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ biologicalSex: "unknown" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ age: 42 }).success).toBe(false);
  });
  it('validates an optional night default and distinguishes omission from clearing',()=>{
    for(const defaultSleepingArrangement of ['alone','shared_room','shared_bed',null])expect(profilePatchSchema.parse({defaultSleepingArrangement})).toEqual({defaultSleepingArrangement});
    expect(profilePatchSchema.parse({displayName:'Syntetisk'})).not.toHaveProperty('defaultSleepingArrangement');
    expect(profilePatchSchema.safeParse({defaultSleepingArrangement:'sometimes'}).success).toBe(false);
  });
  it("calculates completed years at the local birthday without treating unknown as zero", () => {
    expect(ageOnDate("2000-10-27", "2026-10-26")).toBe(25);
    expect(ageOnDate("2000-10-27", "2026-10-27")).toBe(26);
    expect(ageOnDate("2000-10-27", "2026-10-28")).toBe(26);
    expect(ageOnDate("2000-02-29", "2025-02-28")).toBe(24);
    expect(ageOnDate("2000-02-29", "2025-03-01")).toBe(25);
    expect(ageOnDate(null, "2026-10-26")).toBeNull();
    expect(ageOnDate("2026-10-27", "2026-10-26")).toBeNull();
    expect(ageOnDate("2000-02-30", "2026-10-26")).toBeNull();
  });
  it("uses the profile calendar date across UTC and daylight-saving boundaries", () => {
    const now = new Date("2026-10-25T23:30:00Z");
    expect(profileLocalDate("Europe/Oslo", now)).toBe("2026-10-26");
    expect(profileLocalDate("America/Los_Angeles", now)).toBe("2026-10-25");
    expect(ageOnDate("2000-10-26", profileLocalDate("Europe/Oslo", now))).toBe(26);
    expect(ageOnDate("2000-10-26", profileLocalDate("America/Los_Angeles", now))).toBe(25);
  });
});
