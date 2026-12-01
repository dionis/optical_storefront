import { computePayoutBalance } from "../src/lib/referral-payouts";

describe("computePayoutBalance", () => {
  it("subtracts paid, processing, and pending payouts while ignoring voided and failed", () => {
    const bal = computePayoutBalance(250.55, [
      { amount_cents: 10000, status: "paid" },
      { amount_cents: 2550, status: "processing" },
      { amount_cents: 5000, status: "voided" },
      { amount_cents: 3000, status: "failed" },
    ]);
    expect(bal).toEqual({ earned: 250.55, paid: 125.5, pending: 125.05 });
  });

  it("never drops pending below zero if payouts exceed earned", () => {
    const bal = computePayoutBalance(50, [{ amount_cents: 8000, status: "paid" }]);
    expect(bal).toEqual({ earned: 50, paid: 80, pending: 0 });
  });
});
