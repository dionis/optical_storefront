/**
 * T20: GET /admin/sellers asked for each seller's staff profile on its own (an N+1: a profile query per row).
 * `sellersWithAddress` reads all the profiles at once and must give exactly what the per-seller version gives.
 */
import { sellerWithAddress, sellersWithAddress } from "../src/lib/seller-address";
import { profileOf, profilesByUser } from "../src/lib/staff-profile-data";
import type { Seller } from "../src/lib/sellers";

jest.mock("../src/lib/staff-profile-data", () => ({
  profilesByUser: jest.fn(),
  profileOf: jest.fn(),
  saveProfile: jest.fn(),
}));
jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn() }));

const seller = (over: Partial<Seller>): Seller => ({ id: "s", code: "S", name: "S", user_id: null, address: null, address_separate: false, ...over } as unknown as Seller);
const PROFILES: Record<string, { address: string | null }> = {
  u1: { address: "Calle 8 #100" },
  u2: { address: "Otra dirección" },
  u3: { address: null },
};

beforeEach(() => {
  jest.clearAllMocks();
  (profilesByUser as jest.Mock).mockImplementation(async (_c: unknown, ids: string[]) => new Map(ids.map((id) => [id, PROFILES[id] ?? { address: null }])));
  (profileOf as jest.Mock).mockImplementation(async (_c: unknown, id: string) => PROFILES[id] ?? { address: null });
});

describe("sellersWithAddress", () => {
  const list = [
    seller({ id: "a", user_id: "u1", address: "Calle 8 #100" }), // one address
    seller({ id: "b", user_id: "u2", address: "Mi dirección" }), // conflict
    seller({ id: "c", user_id: "u2", address: "Mi dirección", address_separate: true }), // kept apart
    seller({ id: "d", user_id: "u3", address: null }), // only the seller has none
    seller({ id: "e", user_id: null, address: "Sin cuenta" }), // no staff account
    seller({ id: "f", user_id: "missing", address: "x" }), // profile row absent
  ];

  it("gives the same rows, in the same order, as the one-by-one version", async () => {
    const one = await Promise.all(list.map((s) => sellerWithAddress({} as never, s)));
    const many = await sellersWithAddress({} as never, list);
    expect(many).toEqual(one);
    expect(many.map((s) => s.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("reads the profiles in ONE query, and none when no seller has an account", async () => {
    (profilesByUser as jest.Mock).mockClear();
    await sellersWithAddress({} as never, list);
    expect(profilesByUser).toHaveBeenCalledTimes(1);
    expect((profilesByUser as jest.Mock).mock.calls[0][1].sort()).toEqual(["missing", "u1", "u2", "u2", "u3"].sort());
    (profilesByUser as jest.Mock).mockClear();
    const none = await sellersWithAddress({} as never, [seller({ id: "z" })]);
    expect(none[0].address_link).toBeNull();
    expect(await sellersWithAddress({} as never, [])).toEqual([]);
  });
});
