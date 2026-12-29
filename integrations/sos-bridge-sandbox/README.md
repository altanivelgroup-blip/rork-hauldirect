# HaulDirect → Veloz SOS secure bridge | sandbox checkpoint

This branch adds a standalone **server-to-server simulator**, not an app screen,
production route or live emergency service. Nothing under the existing HaulDirect
or Veloz SOS application directories is changed by this checkpoint.

## What is implemented
- Driver-side submission through an injected server-side authenticated-session
  resolver; actor/fleet/driver identifiers come from that server boundary.
- Fleet operator read-only status lookup only after an injected server-owned
  driver membership check. No operator mutation is exposed on the sender.
- Versioned, HMAC-authenticated request and response envelopes, with method/path,
  direction, partner, timestamp, nonce and exact-body hash binding. The nonce
  cache and clock window block replay. Runtime-generated test keys are never
  committed; this is a sandbox transport, not production credentials.
- Strict simulation-only schema, synthetic test IDs, fixed location fixture, no
  contact information, actual GPS, shipment or payment data.
- Explicit sender opt-in and independent receiver opt-in; disabled is the
  default. The sender will only call an exact 127.0.0.1 HTTP origin with an
  ephemeral port. It cannot be pointed at an internet or production address.
- Signed, validated status history; reject stale/conflicting receipts, incorrect
  incident IDs, forged responses, timeouts and unconfirmed delivery.
- Real loopback test from this repository's sender to the separately checked-out
  SOS receiver; every one of the normal six operator response steps mirrors to
  the authenticated driver and approved operator.
- The receiver owns idempotency, one-active-case-per-driver, bounded volume,
  tenant/driver checks, and the simulated operator-only response state machine.

## Run the isolated tests
Require Node 22.18+ (Node 24 recommended). No npm packages or Firebase required.
From the HaulDirect repo, in this folder:

```powershell
node --test sender.test.mjs
# Point at the *receiver integration folder* from the separate SOS repo branch:
$env:SOS_BRIDGE_RECEIVER_DIR = "C:\path\to\rork-veloz-sos-2.0\integrations\sos-bridge-sandbox"
node --test end-to-end.test.mjs
```

On bash:
```bash
SOS_BRIDGE_RECEIVER_DIR=/path/to/rork-veloz-sos-2.0/integrations/sos-bridge-sandbox node --test end-to-end.test.mjs
```

Receiver branch: `feat/hauldirect-sos-bridge-receiver-sandbox` in
`altanivelgroup-blip/rork-veloz-sos-2.0`. The receiver tests import the existing
pure SOS response projection to confirm that the normal six-step flow remains
compatible. Both protocol files must be byte-identical.

## Important constraints
These are local simulated sessions and incidents, not real driver or HQ login.
No route is added to HaulDirect or Veloz SOS, no real dispatch or vendor contact
is possible, and there is no production deployment configuration. The receiver
uses process-local maps; restarting discards them. The two test switches only
enable the simulator. They cannot activate a commercial SOS connection.
A test receipt is not real help. A received request is not acknowledged, assigned,
or dispatched until separately confirmed.

See GO-LIVE-GATES.md for the explicit work remaining before activation.

## Commercial-only policy (HaulDirect)

HaulDirect transportation drivers are always commercial service customers.
A passenger car being hauled is cargo; it does not determine the operating
vehicle or the response tier. The sender derives `driverTier: commercial`
server-side; the mobile intake may not specify or override a tier. The receiver
independently enforces it and returns commercial-only signed receipts.

Allowed operating vehicle classes are the existing Veloz SOS commercial
classifications: `class3_5_dually_hotshot`, `box_truck`, `class7_8_semi`.
The existing consumer classifications (car, SUV, light pickup) fail closed.
If a lighter operating vehicle is used commercially, define a reviewed commercial
class in the live intake contract rather than routing it as consumer.

Trailer attachment, operating vehicle class and requested service are retained
by the simulated receiver. No real vendor lookup runs in this checkpoint.
Future commercial vendor selection must permit commercial or both-tier vendors
only when their specific service, equipment, coverage and trailer-recovery
capabilities actually qualify. No passenger-only vendor routing.
