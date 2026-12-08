import { describe, expect, it } from "vitest";
import { checkUrl, isPrivateAddress } from "../src/fetchPage.ts";

describe("garde-fous de l'import par lien", () => {
  it("reconnaît les adresses privées", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.0.1", "169.254.169.254", "100.64.0.1", "::1", "fd12::1", "fe80::1", "::ffff:10.0.0.1", "0.0.0.0"])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "2606:4700::1111", "172.32.0.1"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("refuse les schémas, ports et hôtes dangereux", async () => {
    const pub = async () => ["93.184.216.34"];
    await expect(checkUrl("file:///etc/passwd", pub)).rejects.toThrow("http(s)");
    await expect(checkUrl("http://exemple.org:6379/", pub)).rejects.toThrow("Port");
    await expect(checkUrl("http://127.0.0.1/", pub)).rejects.toThrow("refusée");
    await expect(checkUrl("http://interne.test/", async () => ["10.0.0.5"])).rejects.toThrow("refusée");
    await expect(checkUrl("https://www.exemple.org/chant.html", pub)).resolves.toBeInstanceOf(URL);
  });
});
