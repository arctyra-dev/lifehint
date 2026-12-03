import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/providers", () => ({ useSession: () => ({ refresh: () => {} }) }));
import { ProfileForm } from "@/components/profile-settings-form";

const profile = { userId: "synthetic", displayName: "Syntetisk profil", timeZone: "Europe/Oslo", isDemo: true, mfaEnabled: false, aiConsent: false, autoLog: false };
afterEach(() => vi.useRealTimers());
describe("optional profile settings rendering", () => {
  it("shows unanswered optional fields and no invented age", () => {
    const html = renderToStaticMarkup(createElement(ProfileForm, { profile }));
    expect(html).toContain("Fødselsdato"); expect(html).toContain("Biologisk kjønn");
    expect(html).toContain("Ikke oppgitt"); expect(html).toContain('type="date"');
    expect(html).toContain('Standard soveforhold');
    expect(html).not.toContain('type="date" required'); expect(html).not.toContain("0 år");
  });
  it("renders calculated years and an explicit clear action for a known date", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-25T23:30:00Z"));
    const html = renderToStaticMarkup(createElement(ProfileForm, { profile: { ...profile, birthDate: "2000-10-26", biologicalSex: "male" } }));
    expect(html).toContain("26 år"); expect(html).toContain("Fjern fødselsdato");
    expect(html).toContain('max="2026-10-26"');
    expect(html).not.toContain("Kjønnsidentitet");
  });
});
