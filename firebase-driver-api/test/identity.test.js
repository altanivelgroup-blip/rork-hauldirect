"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {PROJECT,ISSUER,settings,profile,handleIdentity} = require("../identity-core");
const env = {GCLOUD_PROJECT:PROJECT,HD_DRIVER_IDENTITY_ENABLED:"1",HD_DRIVER_IDENTITY_TEST_UIDS:"driver-a",HD_DRIVER_IDENTITY_EXCLUDED_UIDS:"operator-a"};
const request = {method:"GET",authorization:"Bearer synthetic-token",hasQuery:false};
const claim = {uid:"driver-a",sub:"driver-a",email:"driver@example.invalid",aud:PROJECT,iss:ISSUER};
const row = {id:"test-driver",data:{firebaseUid:"driver-a",name:"TEST Driver",active:true,email:claim.email,emailLower:claim.email,testRun:"dispatch-preview",secret:"never return this"}};
function deps({token=claim,rows=[row],verifyError=null,lookupError=null}={}) {
  let verifies=0,reads=0;
  return {get verifies(){return verifies;},get reads(){return reads;},
    verify:async()=>{verifies++;if(verifyError)throw verifyError;return token;},
    findDrivers:async uid=>{reads++;assert.equal(uid,"driver-a");if(lookupError)throw lookupError;return typeof rows==="function"?rows(reads):rows;}
  };
}
test("default, wrong project, conflicting runtime and incomplete/overlapping allowlists fail closed",async()=>{
  for(const bad of [{},{...env,HD_DRIVER_IDENTITY_ENABLED:"0"},{...env,GCLOUD_PROJECT:"veloz-os"},{...env,GOOGLE_CLOUD_PROJECT:"veloz-os"},
    {...env,HD_DRIVER_IDENTITY_TEST_UIDS:""},{...env,HD_DRIVER_IDENTITY_TEST_UIDS:"driver-a,driver-a"},{...env,HD_DRIVER_IDENTITY_EXCLUDED_UIDS:"driver-a"}]){
    const d=deps();assert.equal(settings(bad),null);assert.equal((await handleIdentity(request,d,bad)).status,404);assert.equal(d.verifies,0);assert.equal(d.reads,0);
  }
});
test("no credentials or malformed bearer rejected before any auth or Firestore access",async()=>{
  for(const authorization of [undefined,"Basic a","Bearer ","Bearer a b"]){const d=deps();assert.equal((await handleIdentity({...request,authorization},d,env)).status,401);assert.equal(d.verifies,0);assert.equal(d.reads,0);}
});
test("GET only, no query selectors",async()=>{
  const d=deps();assert.equal((await handleIdentity({...request,method:"POST"},d,env)).status,405);assert.equal((await handleIdentity({...request,hasQuery:true},d,env)).status,400);assert.equal(d.verifies,0);
});
test("wrong Firebase audience, issuer, uid and email rejected before database",async()=>{
  for(const token of [{...claim,aud:"veloz-os"},{...claim,iss:"https://wrong.invalid"},{...claim,sub:"someone-else"},{...claim,email:null}]){
    const d=deps({token});assert.equal((await handleIdentity(request,d,env)).status,401);assert.equal(d.reads,0);
  }
});
test("operator and unknown uid cannot query driver data",async()=>{
  for(const uid of ["operator-a","unknown"]){const d=deps({token:{...claim,uid,sub:uid}});assert.equal((await handleIdentity(request,d,env)).status,403);assert.equal(d.reads,0);}
});
test("revoked token rejected, infrastructure failures do not misreport credentials",async()=>{
  for(const [code,status] of [["auth/id-token-revoked",401],["auth/insufficient-permission",503]]){const d=deps({verifyError:{code}});assert.equal((await handleIdentity(request,d,env)).status,status);assert.equal(d.reads,0);}
});
test("correct driver only gets minimized identity, operations remain locked",async()=>{
  const d=deps();const result=await handleIdentity(request,d,env);assert.deepEqual(result,{status:200,body:{ok:true,version:1,mode:"identity_only_pilot",projectId:PROJECT,role:"driver",driver:{id:"test-driver",uid:"driver-a",email:claim.email,name:"TEST Driver",active:true},operationsEnabled:false}});assert.equal(d.reads,2);assert.equal(d.verifies,1);
});
test("missing, duplicate, inactive, unmarked, wrong email/UID, and owner profiles rejected",async()=>{
  const modify=patch=>({...row,data:{...row.data,...patch}});
  for(const rows of [[],[row,row],[modify({active:false})],[modify({active:"true"})],[modify({testRun:""})],[modify({name:"Robert"})],[modify({email:"wrong@example.invalid"})],[modify({emailLower:"wrong@example.invalid"})],[modify({firebaseUid:"wrong"})],[{...row,id:"owner"}]]){
    assert.equal(profile(rows,claim.uid,claim.email),null);const d=deps({rows});assert.equal((await handleIdentity(request,d,env)).status,403);
  }
});
test("deactivation, duplicate or replacement during verification fail closed",async()=>{
  for(const next of [[{...row,data:{...row.data,active:false}}],[row,row],[{...row,id:"replacement"}]]){
    const d=deps({rows:n=>n===1?[row]:next});assert.equal((await handleIdentity(request,d,env)).status,403);assert.equal(d.reads,2);
  }
});
test("database error sanitized",async()=>{
  const d=deps({lookupError:new Error("secret internal path")});assert.deepEqual(await handleIdentity(request,d,env),{status:503,body:{ok:false,code:"identity_unavailable"}});
});
