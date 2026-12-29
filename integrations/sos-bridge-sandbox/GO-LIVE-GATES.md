# Required live-service gates — not cleared by simulator passes

The current branch is not deployable as a live roadside emergency service.
The operator authorized going live after all tests pass. "All" in this case
must include the production-specific gates below, not only offline/loopback tests.

## Observed compatibility constraints (read-only source inspection)
- The current Veloz SOS 2.0 web application is a client-side SPA; its Vercel
  configuration rewrites to index.html. It has no existing external server
  intake endpoint that this checkpoint can safely call.
- Its existing actions use the signed-in Veloz Firebase user's identity,
  Firestore transactions, scoped operator policies, the canonical
  `sos_incidents` collection, and typed safety/closure evidence.
- HaulDirect has a different Firebase project and its existing driver-profile
  authorization lives server-side. A HaulDirect UID/email must **never** be
  silently treated as a Veloz SOS UID or a Veloz SOS guest.
- The existing SOS workflow also supports legitimate resolution without
  dispatch and withdrawal before acknowledgment, and distinguishes typed safety
  receipts from generic check-ins. The sandbox currently exercises the normal
  six-step assigned-responder path only. Production must preserve those other
  states without marking skipped dispatch/assignment/welfare/closure as done.
- The current HaulDirect Driver Firebase connection is a separate draft branch;
  its real driver-authentication and assignments are not yet verified.

## Gate 1 — explicit identity and authorization contract
Verify the real HaulDirect driver authentication, active fleet membership and
owner-operator authorization against the approved backend. Design an external
identity mapping on the SOS side; use a separately permissioned service identity,
not a shared Firebase Admin key or direct client access to the other database.
Production service auth should use managed short-lived audience-scoped credentials
or a reviewed rotating key strategy, with replay protection and revocation.

## Gate 2 — isolated durable external intake
Add a separately deployed receiving service, with durable transactional intake,
idempotency, audit records, retention policies, per-tenant authorization and
rate protections. Keep external intake separate from `sos_incidents` until
an authorized response operator accepts it through a reviewed adapter. Never
write directly to existing operational incident/vendor collections using broad
Admin privileges. Confirm responder availability, scope, and commercial-service
coverage before real activation. No automatic vendor dispatch or billing.

## Gate 3 — accurate live mirror and emergency fallback
Map server-confirmed canonical SOS evidence to each mirrored state, including
early resolution and withdrawal. Driver and HaulDirect operator have read-only
response progression; actual SOS operators retain action authority. Provide
clear pending/unconfirmed and offline states, timeout/retry with durable
idempotency, a stale-data indicator, and separate direct emergency-call access.
No UI may imply that real help is dispatched or guaranteed merely because
intake was received. Ensure both independent kill switches default off,
fail closed, and have monitoring and rollback. A disabled switch prevents new
actions; it must not erase an already accepted incident.

## Gate 4 — controlled staged verification
Use isolated databases/test credentials or a dedicated staging scope; never
create fake active alerts in production. Verify actual driver auth, cross-fleet
and cross-role isolation, real operator intake, six-step normal process plus
exception paths, no unauthorized mutation and resilient restart/retry behavior.
Verify GPS consent, service contact data minimization, encryption and deletion,
and real-device display. Confirm no regression of existing live SOS/HQ workflows
and no changed vendor counts. Test emergency fallback without calling real
responders, and confirm operational responder coverage with the operator.

## Gate 5 — production release
Review the exact service endpoints, IAM scopes, persistence and deployment
configuration; record known-good commits, test results, rollback instructions and
health monitoring. Only after every live-service gate passes should the operator
enable the production switches. Do not promote the simulator—it has no durable
persistence, does not perform real identity verification, never accepts live
GPS/PII and cannot be configured for external network access.

Rollback for this checkpoint: close/revert the draft branches; neither live
application, Firebase rules nor any deployment is changed by these additions.

## Mandatory commercial routing policy

All HaulDirect roadside requests are commercial, regardless of their cargo.
The sandbox enforces commercial-only operating equipment and immutable
server-derived commercial tier at both ends. In staging, validate the canonical
Veloz SOS commercial intake and vendor filter: commercial or both-tier vendors
must have verified appropriate equipment/service/coverage for the operating
truck and attached trailer. Reject passenger-only vendors and consumer
vehicle/tier requests. Any lighter commercial vehicle mapping requires an
explicit reviewed commercial SOS class before activation. No actual vendor
selection or dispatch has been enabled in these drafts.
