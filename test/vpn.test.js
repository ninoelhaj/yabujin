import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lockdownOn, mullvadStatus, readStatus, waitForMullvad, watchMullvad } from "../src/vpn.js";

const CONNECTED = "Connected\n    Relay:                  se-got-wg-001\n    Features:               Quantum Resistance\n    Visible location:       Sweden, Gothenburg. IPv4: 185.213.154.1\n";
const DISCONNECTED = "Disconnected\n    Visible location:       Somewhere, Town. IPv4: 203.0.113.9\n";

describe("vérification de Mullvad", () => {
  it("lit l'état de la commande mullvad sans jamais garder l'IP réelle", () => {
    assert.deepEqual(readStatus(CONNECTED), { state: "connected", relay: "se-got-wg-001", place: "Sweden, Gothenburg" });
    const off = readStatus(DISCONNECTED);
    assert.equal(off.state, "disconnected");
    assert.equal(off.place, null);
    assert.equal(JSON.stringify(off).includes("203.0.113.9"), false);
    assert.equal(readStatus("Connecting to se-got-wg-001...").state, "connecting");
    assert.equal(readStatus("Connected to se-got-wg-001 in Gothenburg, Sweden").place, "Gothenburg, Sweden");
    assert.equal(readStatus("").state, "unknown");
  });

  it("passe par le site de Mullvad quand la commande n'est pas installée", async () => {
    const asked = [];
    const status = await mullvadStatus({
      cli: async () => null,
      fetchImpl: async (url) => {
        asked.push(url);
        return Response.json({ mullvad_exit_ip: true, mullvad_exit_ip_hostname: "fr-par-wg-001", country: "France" });
      },
    });
    assert.deepEqual(status, { state: "connected", relay: "fr-par-wg-001", place: "France", via: "api" });
    assert.deepEqual(asked, ["https://am.i.mullvad.net/json"]);
    const off = await mullvadStatus({ cli: async () => null, fetchImpl: async () => Response.json({ mullvad_exit_ip: false, country: "France" }) });
    assert.equal(off.state, "disconnected");
    assert.equal(off.place, null);
    const nothing = await mullvadStatus({ cli: async () => null, fetchImpl: async () => { throw new Error("hors ligne"); } });
    assert.equal(nothing.state, "unknown");
  });

  it("attend la connexion avant de laisser démarrer le bot, en le rappelant de temps en temps", async () => {
    const answers = ["disconnected", "connecting", "disconnected", "disconnected", "connected"];
    const events = [];
    const status = await waitForMullvad({
      check: async () => ({ state: answers.shift(), place: "Sweden" }),
      onWaiting: () => events.push("attente"),
      onRemind: (_status, waited) => events.push(`rappel ${waited}`),
      stepMs: 5,
      remindMs: 10,
      sleep: async () => {},
    });
    assert.equal(status.state, "connected");
    assert.deepEqual(events, ["attente", "rappel 10"]);
  });

  it("ne fait rien attendre quand Mullvad est déjà connecté", async () => {
    let waiting = false;
    const status = await waitForMullvad({ check: async () => ({ state: "connected" }), onWaiting: () => { waiting = true; } });
    assert.equal(status.state, "connected");
    assert.equal(waiting, false);
  });

  it("prévient une seule fois quand le VPN se coupe, puis quand il revient", async (t) => {
    const answers = ["connected", "disconnected", "disconnected", "unknown", "connected"];
    const events = [];
    const stop = watchMullvad({ check: async () => ({ state: answers.shift() ?? "connected" }), onLost: () => events.push("coupé"), onBack: () => events.push("revenu"), everyMs: 5 });
    t.after(stop);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepEqual(events, ["coupé", "revenu"]);
  });

  it("lit le blocage du trafic sans VPN", async () => {
    assert.equal(await lockdownOn({ cli: async () => "Block traffic when the VPN is disconnected: on\n" }), true);
    assert.equal(await lockdownOn({ cli: async () => "Block traffic when the VPN is disconnected: off\n" }), false);
    assert.equal(await lockdownOn({ cli: async () => null }), null);
  });
});
