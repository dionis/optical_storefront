jest.mock("../src/lib/lens-matrix", () => ({
  loadLensMatrix: jest.fn(async () => ({ designs: [], materials: [], base_prices: [], photos: [], ars: [] })),
  loadLensMatrixForStore: jest.fn(),
}));
jest.mock("../src/lib/online-store", () => ({ onlineStore: jest.fn(async () => null) }));
jest.mock("../src/lib/web-rounding", () => ({ roundWebLensMatrix: (m: unknown) => m }));

import { GET } from "../src/api/store/lens-config/matrix/route";

it("GET /store/lens-config/matrix carries rules.bifocal_photo for the browser", async () => {
  let body: Record<string, unknown> = {};
  await GET({ scope: { resolve: () => ({}) } } as never, { json: (b: Record<string, unknown>) => { body = b; } } as never);
  expect(body.rules).toEqual({ bifocal_photo: { sph_min: 1, sph_max: 3, add_max: 3 } });
  expect(body.designs).toEqual([]);
});
