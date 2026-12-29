"use strict";

const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { PROJECT, handleIdentity } = require("./identity-core");

function app() {
  return getApps().find(a => a.name === "hauldirect-driver-pilot")
    || initializeApp({ projectId: PROJECT }, "hauldirect-driver-pilot");
}

// One narrowly scoped HTTPS API. Network reachability is intentional for
// mobile clients; every identity response requires verified Firebase Auth,
// exact test UID and an active matching test profile. Default gate is OFF.
exports.hauldirectDriverIdentity = onRequest(
  { region:"us-central1", invoker:"public", cors:false, minInstances:0, maxInstances:1, memory:"256MiB", timeoutSeconds:15 },
  async (req,res) => {
    const outcome = await handleIdentity(
      { method:req.method, authorization:req.get("authorization"), hasQuery:Object.keys(req.query || {}).length > 0 },
      {
        verify:token => getAuth(app()).verifyIdToken(token,true),
        findDrivers:async uid => {
          const snapshot = await getFirestore(app()).collection("drivers").where("firebaseUid","==",uid).limit(2).get();
          return snapshot.docs.map(d => ({id:d.id,data:d.data()}));
        }
      },
      process.env
    );
    res.set("Cache-Control","no-store");
    res.set("X-Content-Type-Options","nosniff");
    res.status(outcome.status).json(outcome.body);
  }
);
