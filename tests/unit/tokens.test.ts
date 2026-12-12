import { describe, expect, it } from "vitest";
import {
  deriveTicketToken,
  formatTicketCode,
  generateRandom32ByteToken,
  hashTicketToken,
  verifyTokenMatchesHash,
} from "@/server/tickets/tokens";

describe("Ticket Token Generation and Hashing", () => {
  it("generates unique 32-byte base64url tokens whose SHA-256 hash verifies cleanly", () => {
    const tokenA = generateRandom32ByteToken();
    const tokenB = generateRandom32ByteToken();

    expect(tokenA).not.toBe(tokenB);
    expect(Buffer.from(tokenA, "base64url").byteLength).toBe(32);

    const hashA = hashTicketToken(tokenA);
    expect(hashA).toHaveLength(64); // SHA-256 hex
    expect(hashA).not.toBe(tokenA);
    expect(verifyTokenMatchesHash(tokenA, hashA)).toBe(true);
    expect(verifyTokenMatchesHash(tokenB, hashA)).toBe(false);
  });

  it("derives deterministic 32-byte tokens per ticket and rotation and changes on rotation", () => {
    const t1 = deriveTicketToken({
      ticketId: "11111111-1111-1111-1111-111111111111",
      registrationId: "22222222-2222-2222-2222-222222222222",
      rotation: 1,
    });
    const t1Again = deriveTicketToken({
      ticketId: "11111111-1111-1111-1111-111111111111",
      registrationId: "22222222-2222-2222-2222-222222222222",
      rotation: 1,
    });
    const t2 = deriveTicketToken({
      ticketId: "11111111-1111-1111-1111-111111111111",
      registrationId: "22222222-2222-2222-2222-222222222222",
      rotation: 2,
    });

    expect(t1).toBe(t1Again);
    expect(t1).not.toBe(t2);
    expect(Buffer.from(t1, "base64url").byteLength).toBe(32);
    expect(verifyTokenMatchesHash(t1, hashTicketToken(t1))).toBe(true);
    expect(verifyTokenMatchesHash(t1, hashTicketToken(t2))).toBe(false);
  });

  it("formats non-secret ticket reference codes cleanly", () => {
    const code = formatTicketCode("abcdef12-3456-7890-abcd-ef1234567890", 1);
    expect(code).toBe("TKT-ABCDEF12-R1");
  });
});
