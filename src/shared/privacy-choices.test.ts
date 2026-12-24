import { describe, expect, it } from "vitest";
import {
  allowsConversions,
  effectivePrivacyChoices,
  productUpdatesOnByDefault,
  readPrivacyCookie,
  requiresOptIn,
} from "./privacy-choices";

describe("privacy choices", () => {
  it("requires a separate conversion opt-in and honors Global Privacy Control", () => {
    const old = "openseo_privacy=a1.d1.m2";
    expect(allowsConversions(old, true, false)).toBe(false);
    expect(allowsConversions(old, false, false)).toBe(true);
    const consent = "openseo_privacy=a0.d0.m0; openseo_conversion_choice=1";
    expect(allowsConversions(consent, true, false)).toBe(true);
    expect(allowsConversions(consent, false, true)).toBe(false);
  });

  it("needs opt-in for EEA/UK/Swiss and unknown locations only", () => {
    expect(requiresOptIn("DE")).toBe(true);
    expect(requiresOptIn("GB")).toBe(true);
    expect(requiresOptIn(null)).toBe(true);
    expect(requiresOptIn("XX")).toBe(true);
    expect(requiresOptIn("T1")).toBe(true);
    expect(requiresOptIn("US")).toBe(false);
  });

  it("starts product-update emails on only outside opt-in regions and Canada", () => {
    expect(productUpdatesOnByDefault("US")).toBe(true);
    expect(productUpdatesOnByDefault("DE")).toBe(false);
    expect(productUpdatesOnByDefault("CA")).toBe(false);
    expect(productUpdatesOnByDefault(null)).toBe(false);
  });

  it("keeps optional tracking off until an opt-in visitor chooses", () => {
    expect(
      effectivePrivacyChoices({
        saved: null,
        optIn: true,
        globalPrivacyControl: false,
      }),
    ).toEqual({ analytics: false, referrals: false, advertising: false });
  });

  it("lets Global Privacy Control override a saved advertising choice", () => {
    const saved = readPrivacyCookie("other=1; openseo_privacy=a1.d1.m2");
    expect(
      effectivePrivacyChoices({
        saved,
        optIn: false,
        globalPrivacyControl: true,
      }),
    ).toEqual({ analytics: true, referrals: false, advertising: false });
  });

  it("asks again for a Meta yes given under the old wording, but keeps a no", () => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
    const choices = (cookie: string) =>
      effectivePrivacyChoices({
        saved: readPrivacyCookie(cookie),
        optIn: true,
        globalPrivacyControl: false,
      });
    expect(readPrivacyCookie("openseo_privacy=a1.d1.m1")?.advertising).toBe(
      undefined,
    );
    expect(choices("openseo_privacy=a1.d1.m1").advertising).toBe(false);
    expect(choices("openseo_privacy=a1.d1.m0").advertising).toBe(false);
    expect(choices("openseo_privacy=a1.d1.m2").advertising).toBe(true);
  });

  it("applies the region default to Meta in a cookie saved before that choice existed", () => {
    const saved = readPrivacyCookie("openseo_privacy=a1.d1");
    expect(
      effectivePrivacyChoices({
        saved,
        optIn: true,
        globalPrivacyControl: false,
      }),
    ).toEqual({ analytics: true, referrals: true, advertising: false });
    expect(
      effectivePrivacyChoices({
        saved,
        optIn: false,
        globalPrivacyControl: false,
      }).advertising,
    ).toBe(true);
  });
});
