import {
  decryptSecret,
  encryptSecret,
  maskPayoutAccount,
  normalizePayoutAccount,
  revealPayoutAccount,
} from "../src/lib/payout-account";

beforeAll(() => {
  process.env.PAYOUT_ENCRYPTION_KEY = "unit-test-payout-secret-key";
});

describe("payout-account encryption & validation", () => {
  it("encrypts and decrypts secrets with AES-256-GCM", () => {
    const cipher = encryptSecret("1234567890");
    expect(cipher.startsWith("enc:v1:")).toBe(true);
    expect(cipher).not.toContain("1234567890");
    expect(decryptSecret(cipher)).toBe("1234567890");
  });

  it("validates bank_transfer, encrypts account_number & tax_id, and masks them cleanly", () => {
    const res = normalizePayoutAccount({
      method: "bank_transfer",
      holder_name: "Sofía Pérez",
      entity_type: "individual",
      country: "us",
      currency: "usd",
      payout_email: "Sofia@Example.com",
      bank_name: "Chase",
      account_type: "checking",
      account_number: "9876543210",
      routing_or_swift: "021000021",
      tax_id: "123-45-6789",
    });
    expect(res.ok).toBe(true);
    if (!res.ok || !res.account) throw new Error("expected ok");

    expect(res.account.country).toBe("US");
    expect(res.account.currency).toBe("USD");
    expect(res.account.payout_email).toBe("sofia@example.com");
    expect(res.account.account_last4).toBe("3210");
    expect(res.account.tax_id_last4).toBe("6789");
    expect(res.account.account_number?.startsWith("enc:v1:")).toBe(true);
    expect(res.account.tax_id?.startsWith("enc:v1:")).toBe(true);

    const masked = maskPayoutAccount(res.account)!;
    expect(masked.account_last4).toBe("3210");
    expect(masked.tax_id_last4).toBe("6789");
    expect(masked.has_account_number).toBe(true);
    expect(masked.payout_email).toBe("so***@example.com");
    expect((masked as unknown as Record<string, unknown>)["account_number"]).toBeUndefined();
    expect((masked as unknown as Record<string, unknown>)["tax_id"]).toBeUndefined();
    expect(masked.summary).toBe("Chase ••••3210");

    const revealed = revealPayoutAccount(res.account)!;
    expect(revealed.account_number).toBe("9876543210");
    expect(revealed.tax_id).toBe("123-45-6789");
  });

  it("preserves existing encrypted account_number when omitted or masked on partial update", () => {
    const first = normalizePayoutAccount({
      method: "bank_transfer",
      holder_name: "Sofía",
      bank_name: "Chase",
      account_number: "111122223333",
    });
    if (!first.ok) throw new Error("expected ok");

    const second = normalizePayoutAccount(
      {
        method: "bank_transfer",
        holder_name: "Sofía M.",
        bank_name: "Chase",
        account_number: "****3333",
      },
      first.account
    );
    expect(second.ok).toBe(true);
    if (!second.ok || !second.account) throw new Error("expected ok");
    expect(revealPayoutAccount(second.account)?.account_number).toBe("111122223333");
  });

  it("validates PayPal, Stripe Connect, Zelle, and rejects missing required fields", () => {
    const badMethod = normalizePayoutAccount({ method: "crypto", holder_name: "A" });
    expect(badMethod).toEqual({ ok: false, reason: "payout_method_invalid" });

    const badBank = normalizePayoutAccount({ method: "bank_transfer", holder_name: "A", bank_name: "Chase" });
    expect(badBank).toEqual({ ok: false, reason: "payout_bank_required" });

    const badPp = normalizePayoutAccount({ method: "paypal", holder_name: "A" });
    expect(badPp).toEqual({ ok: false, reason: "payout_paypal_required" });

    const okPp = normalizePayoutAccount({
      method: "paypal",
      holder_name: "Ana",
      paypal_recipient_type: "EMAIL",
      paypal_recipient_value: "ana@paypal.com",
    });
    expect(okPp.ok).toBe(true);

    const badStripe = normalizePayoutAccount({
      method: "stripe_connect",
      holder_name: "Ana",
      payout_email: "ana@example.com",
      stripe_account_id: "bad_123",
    });
    expect(badStripe).toEqual({ ok: false, reason: "payout_stripe_id_invalid" });

    const okStripe = normalizePayoutAccount({
      method: "stripe_connect",
      holder_name: "Ana",
      payout_email: "ana@example.com",
      stripe_account_id: "acct_12345678",
      stripe_account_type: "express",
    });
    expect(okStripe.ok).toBe(true);

    const badZelle = normalizePayoutAccount({ method: "zelle", holder_name: "Ana" });
    expect(badZelle).toEqual({ ok: false, reason: "payout_identifier_required" });
  });
});
