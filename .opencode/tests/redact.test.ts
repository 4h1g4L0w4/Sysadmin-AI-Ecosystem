import { describe, expect, it } from "vitest";
import { redactSecrets } from "../lib/_redact";

describe("redactSecrets", () => {
  it.each([
    ["password=FAKEVAL1"],
    ['{"password":"FAKEVAL1"}'],
    ["Authorization: Bearer FAKEVAL1abc"],
    ["DB_PASSWORD: 'FAKEVAL1'"],
    ["TOTP_ENCRYPTION_KEY=FAKEVAL1"],
    ["postgres://app:FAKEVAL1@db:5432/x"],
    ["redis-server --requirepass FAKEVAL1"],
    ["mysqldump --password=FAKEVAL1 db"],
    ['{"name":"DB_PASSWORD","value":"FAKEVAL1"}'],
    ["- name: API_TOKEN\n  value: FAKEVAL1"],
    ["-----BEGIN RSA PRIVATE KEY-----\nFAKEVAL1\n-----END RSA PRIVATE KEY-----"],
  ])("oculta %s", (input) => {
    const out = redactSecrets(input);
    expect(out).not.toContain("FAKEVAL1");
    expect(out).toContain("[REDACTED]");
  });

  it("conserva IPs, puertos y texto normal", () => {
    const s = "nginx en 10.0.0.5:443, secretName: tls-web, postgres://db:5432/x";
    expect(redactSecrets(s)).toBe(s);
  });

  it("es idempotente", () => {
    const once = redactSecrets('token=abc {"secret":"x y"}');
    expect(redactSecrets(once)).toBe(once);
  });
});
