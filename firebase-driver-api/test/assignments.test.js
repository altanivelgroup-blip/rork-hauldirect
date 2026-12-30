"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const {PROJECT,ISSUER}=require("../identity-core");
const {assignmentSettings,projectAssignment,handleAssignments}=require("../assignments-core");
const uid="test-driver-uid",email="driver@example.invalid",operator="operator@example.invalid",id="auto-fixture",freight="freight-fixture";
const env={
  GCLOUD_PROJECT:PROJECT,HD_DRIVER_IDENTITY_ENABLED:"1",HD_DRIVER_IDENTITY_TEST_UIDS:uid,
  HD_DRIVER_IDENTITY_EXCLUDED_UIDS:"test-operator-uid",HD_DRIVER_ASSIGNMENTS_ENABLED:"1",
  HD_DRIVER_ASSIGNMENT_TEST_OPERATOR_EMAIL:operator,HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS:id+","+freight
};
const req={method:"GET",authorization:"Bearer signed-token",hasQuery:false};
const driver={id:"test-driver",uid,email,name:"TEST Driver",active:true};
const profile={id:driver.id,data:{firebaseUid:uid,email,emailLower:email,active:true,testRun:"dispatch-preview",name:"TEST Driver"}};
const claim={uid,sub:uid,email,aud:PROJECT,iss:ISSUER};
const load={id,data:{driverId:driver.id,createdBy:operator,testRun:"dispatch-preview",reference:"TEST Auto",status:"booked",shipmentKind:"auto",
  year:"2025",make:"TEST",model:"Car",originCity:"Las Vegas",originState:"NV",destCity:"Phoenix",destState:"AZ",pickupDate:"2026-12-30",deliveryDate:"2026-12-31",
  phone:"555-PRIVATE",contact:"Private",rateCents:12345,signoffsJson:JSON.stringify({pickup:{photos:[{key:"fleet/auto-fixture/pickup/p-1.jpg"},{key:"fleet/auto-fixture/pickup/p-1.jpg"},{key:"fleet/other/pickup/p-2.jpg"}],signerName:"TEST",signedAt:"2026-12-30T00:00:00Z",signatureKey:"fleet/auto-fixture/pickup/s-1.png"}})}};
const freightLoad={id:freight,data:{...load.data,shipmentKind:"freight",reference:"TEST Freight",commodity:"TEST pallets",pickupDate:"2026-12-29",signoffsJson:"{}"}};
function fixture(overrides={}){
  const calls={verify:0,driver:0,loads:[]};
  return {calls,deps:{
    verify:async()=>{calls.verify++;return claim;},
    findDrivers:async()=>{calls.driver++;return [profile];},
    findLoad:async key=>{calls.loads.push(key);return key===id?load:key===freight?freightLoad:null;},
    ...overrides
  }};
}
test("independent assignment gate defaults off and validates explicit fixture IDs and operator",()=>{
  assert.equal(assignmentSettings({}),null);
  for(const patch of [{HD_DRIVER_ASSIGNMENTS_ENABLED:"0"},{GCLOUD_PROJECT:"other-project"},{HD_DRIVER_IDENTITY_ENABLED:"0"},{HD_DRIVER_ASSIGNMENT_TEST_OPERATOR_EMAIL:""},{HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS:""},{HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS:"a,a"},{HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS:"../other"},{HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS:"a,"}])assert.equal(assignmentSettings({...env,...patch}),null);
  assert.deepEqual(assignmentSettings(env),{operator,ids:[id,freight]});
});
test("disabled, non-GET, query, signed-out and wrong-project requests cannot read shipments",async()=>{
  for(const [request,config,status] of [[req,{...env,HD_DRIVER_ASSIGNMENTS_ENABLED:"0"},404],[{...req,method:"POST"},env,405],[{...req,hasQuery:true},env,400],[{...req,authorization:""},env,401]]){
    const {deps,calls}=fixture();assert.equal((await handleAssignments(request,deps,config)).status,status);assert.deepEqual(calls,{verify:0,driver:0,loads:[]});
  }
  const {deps,calls}=fixture({verify:async()=>({...claim,aud:"other-project"})});
  assert.equal((await handleAssignments(req,deps,env)).status,401);assert.deepEqual(calls.loads,[]);
});
test("operator, unknown driver and duplicate profile cannot read shipments",async()=>{
  for(const c of [{...claim,uid:"test-operator-uid",sub:"test-operator-uid",email:operator},{...claim,uid:"other-uid",sub:"other-uid"}]){
    const f=fixture({verify:async()=>c});assert.equal((await handleAssignments(req,f.deps,env)).status,403);assert.deepEqual(f.calls.loads,[]);
  }
  const f=fixture({findDrivers:async()=>[profile,{...profile,id:"duplicate"}]});assert.equal((await handleAssignments(req,f.deps,env)).status,403);assert.deepEqual(f.calls.loads,[]);
});
test("success mirrors native Phase 3 shape for both cargo types; private fields never leave backend",async()=>{
  const f=fixture();const r=await handleAssignments(req,f.deps,env);
  assert.equal(r.status,200);assert.equal(r.body.mode,"phase3_read_only");assert.equal(r.body.projectId,PROJECT);assert.deepEqual(r.body.driver,driver);
  assert.deepEqual(r.body.assignments.map(a=>[a.id,a.cargo]),[[freight,"TEST pallets"],[id,"2025 TEST Car"]]);
  assert.deepEqual(r.body.assignments[1].pickup,{photoCount:1,signatureRecorded:true,complete:true});
  const out=JSON.stringify(r.body);for(const secret of ["555-PRIVATE","Private","rateCents","fleet/","signatureKey","createdBy"])assert.ok(!out.includes(secret));
  assert.deepEqual(f.calls.loads,[id,freight,id,freight]);assert.equal(f.calls.verify,2);assert.equal(f.calls.driver,4);
});
test("nonfixture, mismatched assignment, owner, nonallowlisted, wrong creator and invalid lifecycle are excluded",()=>{
  const settings=assignmentSettings(env);
  for(const d of [null,{...load,id:"external"},{...load,data:{...load.data,testRun:"production"}},{...load,data:{...load.data,driverId:"other"}},{...load,data:{...load.data,driverId:"owner"}},{...load,data:{...load.data,createdBy:"other@example.invalid"}},{...load,data:{...load.data,status:"unknown"}},{...load,data:{...load.data,reference:""}}])assert.equal(projectAssignment(d,driver,settings),null);
});
test("assignment reassignment and deletion during refresh remove the assignment",async()=>{
  let reads=0;
  const f=fixture({findLoad:async key=>key===freight?null:++reads===1?load:{...load,data:{...load.data,driverId:"another-driver"}}});
  const r=await handleAssignments(req,f.deps,env);assert.equal(r.status,200);assert.deepEqual(r.body.assignments,[]);
});
test("identity change or revocation during shipment reads fails closed",async()=>{
  let reads=0;
  const f=fixture({findDrivers:async()=>++reads<=2?[profile]:[{...profile,data:{...profile.data,active:false}}]});
  assert.equal((await handleAssignments(req,f.deps,env)).status,403);
  let checks=0;
  const g=fixture({verify:async()=>{if(++checks>1)throw Object.assign(new Error("secret"),{code:"auth/id-token-revoked"});return claim;}});
  assert.deepEqual(await handleAssignments(req,g.deps,env),{status:401,body:{ok:false,code:"session_expired"}});
});
test("missing fixture returns empty assignments, not a fake load",async()=>{
  const f=fixture({findLoad:async()=>null});const r=await handleAssignments(req,f.deps,env);assert.equal(r.status,200);assert.deepEqual(r.body.assignments,[]);
});
test("backend errors are sanitized; no raw Firestore details",async()=>{
  const f=fixture({findLoad:async()=>{throw new Error("secret Firestore error");}});
  assert.deepEqual(await handleAssignments(req,f.deps,env),{status:503,body:{ok:false,code:"pilot_unavailable"}});
});
test("actual Phase 6 native decoder accepts projected assignment response", {skip:!process.env.HD_NATIVE_PHASE6_SOURCE},async()=>{
  const fs=require("node:fs");
  const {stripTypeScriptTypes}=require("node:module");
  const js=stripTypeScriptTypes(fs.readFileSync(process.env.HD_NATIVE_PHASE6_SOURCE,"utf8"),{mode:"transform"});
  const native=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
  const f=fixture(),r=await handleAssignments(req,f.deps,env);
  const decoded=native.decodePhase3Snapshot(r.body,{uid,email,token:"signed-token",claims:claim});
  assert.deepEqual(decoded.driver,{id:driver.id,name:driver.name});
  assert.equal(decoded.assignments.length,2);
  assert.equal(decoded.assignments[1].pickup.complete,true);
  assert.throws(()=>native.decodePhase3Snapshot(r.body,{uid:"another-driver",email,token:"signed-token",claims:{...claim,sub:"another-driver"}}));
});
