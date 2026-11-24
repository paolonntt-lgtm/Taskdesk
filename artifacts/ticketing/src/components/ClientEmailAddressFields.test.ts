import { describe, expect, it } from "vitest";
import {
  getClientEmailAddressConflicts,
  parseClientEmailAddresses,
  removeClientEmailAddressAt,
} from "./ClientEmailAddressFields";

describe("client email address fields", () => {
  it("preserves a domain wildcard as one profile entry", () => {
    expect(parseClientEmailAddresses("info@example.it; *@IannettiSRL.it"))
      .toEqual(["info@example.it", "*@iannettisrl.it"]);
  });

  it("removes only the selected address and allows clearing the last one", () => {
    expect(removeClientEmailAddressAt([
      "info@azienda.example",
      "forwarder@posta.example",
      "pec@azienda.example",
    ], 1)).toEqual(["info@azienda.example", "pec@azienda.example"]);
    expect(removeClientEmailAddressAt(["forwarder@posta.example"], 0)).toEqual([]);
  });

  it("warns when a new wildcard overlaps another client's exact address", () => {
    expect(getClientEmailAddressConflicts(["*@iannettisrl.it"], [{
      address: "paolo@iannettisrl.it",
      clientId: 2,
      clientName: "Other Client",
      sources: ["profile"],
    }], 1)).toHaveLength(1);
  });
});
