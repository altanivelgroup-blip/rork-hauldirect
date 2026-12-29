// Runs the real sender and receiver modules from their separate repository
// branches over a real ephemeral loopback HTTP listener. No internet calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createSandboxSender } from './sender.mjs';
import { MODE, FIXTURE, STEPS } from './protocol.mjs';

assert.ok(process.env.SOS_BRIDGE_RECEIVER_DIR,
  'Set SOS_BRIDGE_RECEIVER_DIR to the checked-out SOS receiver integration folder.');
const receiverDir=resolve(process.env.SOS_BRIDGE_RECEIVER_DIR);
const {createSandboxReceiver}=await import(pathToFileURL(join(receiverDir,'receiver.mjs')).href);
const {startLoopbackSandbox}=await import(pathToFileURL(join(receiverDir,'loopback.mjs')).href);
const fixture={mode:MODE,requestId:'test-request-001',category:'tire',vehicleClass:'class3_5_dually_hotshot',
  hasTrailer:true,locationFixture:FIXTURE};
const actors={
  a:{uid:'test-auth-a',role:'driver',active:true,tenantId:'test-company-a',driverId:'test-driver-1'},
  b:{uid:'test-auth-b',role:'driver',active:true,tenantId:'test-company-a',driverId:'test-driver-2'},
  c:{uid:'test-auth-c',role:'driver',active:true,tenantId:'test-company-b',driverId:'test-driver-1'},
  opA:{uid:'test-owner-a',role:'operator',active:true,tenantId:'test-company-a'},
  opB:{uid:'test-owner-b',role:'operator',active:true,tenantId:'test-company-b'},
};
const hq={uid:'test-hq',role:'operator',scope:'hq',active:true};
const error=code=>e=>e?.code===code;
async function setup(t,overrides={}){
  const secret=randomBytes(32);
  let outbound=true,inbound=true;
  const receiver=createSandboxReceiver({secret,isEnabled:()=>inbound,
    authorizeOperator:async session=>session==='hq'?hq:actors[session]??null,...overrides.receiver});
  const http=await startLoopbackSandbox(receiver);t.after(()=>http.close());
  function sender(extra={}){return createSandboxSender({origin:http.origin,secret,isEnabled:()=>outbound,
    authorizeSession:async session=>actors[session]??null,
    canOperatorViewDriver:async(actor,id)=>Object.values(actors).some(a=>a.role==='driver'&&a.active&&a.tenantId===actor.tenantId&&a.driverId===id),
    ...overrides.sender,...extra});}
  return {receiver,http,sender:sender(),newSender:sender,disableOutbound:()=>{outbound=false;},
    enableOutbound:()=>{outbound=true;},disableInbound:()=>{inbound=false;},enableInbound:()=>{inbound=true;}};
}
async function advance(r,receipt,action){
  const extra=action==='assign'?{responderId:'test-responder-001'}:action==='resolve'?{reason:'test-resolved'}:{};
  return r.receiver.advance('hq',{incidentId:receipt.incidentId,expectedVersion:receipt.version,action,
    confirmation:{confirmed:true,...extra}});
}
test('both separately checked-out protocol implementations are byte-for-byte identical',async()=>{
  assert.deepEqual(await readFile(new URL('./protocol.mjs',import.meta.url)),await readFile(join(receiverDir,'protocol.mjs')));
});
test('full six-step lifecycle over real loopback, both driver and fleet operator mirror each receipt',async t=>{
  const r=await setup(t);let receipt=await r.sender.submit('a',fixture);
  assert.equal(receipt.mode,'simulation');assert.equal(receipt.driverTier,'commercial');assert.equal(receipt.state,'received');
  assert.equal(receipt.version,1);
  assert.deepEqual(await r.sender.statusForDriver('a',receipt.incidentId),receipt);
  assert.deepEqual(await r.sender.statusForOperator('opA',receipt.incidentId,actors.a.driverId),receipt);
  for(const action of ['acknowledge','dispatch','assign','driver_safe','resolve','close']){
    receipt=await advance(r,receipt,action);
    assert.equal(receipt.mode,'simulation');
    assert.equal(receipt.driverTier,'commercial');
    assert.equal(receipt.state,STEPS[receipt.version-1]);
    assert.deepEqual(await r.sender.statusForDriver('a',receipt.incidentId),receipt);
    assert.deepEqual(await r.sender.statusForOperator('opA',receipt.incidentId,actors.a.driverId),receipt);
  }
  assert.equal(receipt.state,'closed');
  assert.deepEqual(receipt.history.map(e=>e.step),STEPS);
  assert.equal(r.receiver.inspectForTest().audit.length,7);
  assert.equal(r.receiver.inspectForTest().active,0);
});
test('cross-fleet and cross-driver status attempts are denied over real HTTP',async t=>{
  const r=await setup(t);const a=await r.sender.submit('a',fixture);
  const b=await r.sender.submit('b',fixture);
  const c=await r.sender.submit('c',fixture);
  assert.equal(new Set([a.incidentId,b.incidentId,c.incidentId]).size,3);
  await assert.rejects(r.sender.statusForDriver('b',a.incidentId),error('incident_not_found'));
  await assert.rejects(r.sender.statusForDriver('c',a.incidentId),error('incident_not_found'));
  await assert.rejects(r.sender.statusForOperator('opB',a.incidentId,actors.a.driverId),error('incident_not_found'));
  await assert.rejects(r.sender.statusForOperator('opA',c.incidentId,actors.c.driverId),error('incident_not_found'));
});
test('loss of receipt is unconfirmed; safe retry returns the already accepted incident',async t=>{
  const r=await setup(t);let discard=true;
  const sender=r.newSender({request:async(...args)=>{
    const response=await fetch(...args);
    if(discard){discard=false;await response.arrayBuffer();throw new Error('simulated connectivity loss after acceptance');}
    return response;
  }});
  await assert.rejects(sender.submit('a',fixture),error('delivery_unconfirmed'));
  assert.equal(r.receiver.inspectForTest().count,1);
  const confirmed=await sender.submit('a',fixture);
  assert.equal(confirmed.state,'received');assert.equal(r.receiver.inspectForTest().count,1);
  assert.equal(r.receiver.inspectForTest().audit.length,1);
});
test('concurrent mobile retry requests create exactly one simulated incident via HTTP',async t=>{
  const r=await setup(t);
  const receipts=await Promise.all(Array.from({length:10},()=>r.sender.submit('a',fixture)));
  assert.equal(new Set(receipts.map(x=>x.incidentId)).size,1);
  assert.equal(r.receiver.inspectForTest().count,1);
});
test('outbound and inbound emergency switches each fail closed',async t=>{
  const r=await setup(t);r.disableOutbound();
  await assert.rejects(r.sender.submit('a',fixture),error('outbound_disabled'));
  assert.equal(r.receiver.inspectForTest().count,0);
  r.enableOutbound();r.disableInbound();
  await assert.rejects(r.sender.submit('a',fixture),error('inbound_disabled'));
  assert.equal(r.receiver.inspectForTest().count,0);
  r.enableInbound();const receipt=await r.sender.submit('a',fixture);r.disableInbound();
  await assert.rejects(r.sender.statusForDriver('a',receipt.incidentId),error('inbound_disabled'));
  await assert.rejects(advance(r,receipt,'acknowledge'),error('inbound_disabled'));
  assert.equal(r.receiver.inspectForTest().audit.length,1);
});
test('wrong server credential rejected with no record created',async t=>{
  const r=await setup(t);const sender=r.newSender({secret:randomBytes(32)});
  await assert.rejects(sender.submit('a',fixture),error('unverified_response'));
  assert.equal(r.receiver.inspectForTest().count,0);
});
test('tampered response after real receipt does not appear confirmed',async t=>{
  const r=await setup(t);
  const sender=r.newSender({request:async(...args)=>{
    const real=await fetch(...args);const body=await real.json();
    return new Response(JSON.stringify({...body,state:'assigned'}),{status:real.status,headers:real.headers});
  }});
  await assert.rejects(sender.submit('a',fixture),error('unverified_response'));
  assert.equal(r.receiver.inspectForTest().audit.length,1);
  assert.equal((await r.sender.submit('a',fixture)).state,'received');
});
test('valid signed response captured and replayed against another request rejected',async t=>{
  const r=await setup(t);let saved;
  const sender=r.newSender({request:async(...args)=>{
    if(saved)return new Response(saved.body,{status:saved.status,headers:saved.headers});
    const real=await fetch(...args);saved={status:real.status,headers:real.headers,body:Buffer.from(await real.arrayBuffer())};
    return new Response(saved.body,{status:saved.status,headers:saved.headers});
  }});
  const receipt=await sender.submit('a',fixture);
  await assert.rejects(sender.statusForDriver('a',receipt.incidentId),error('unverified_response'));
});
test('accepted incident does not automatically advance or claim assistance was dispatched',async t=>{
  const r=await setup(t);const receipt=await r.sender.submit('a',fixture);
  assert.equal((await r.sender.statusForDriver('a',receipt.incidentId)).state,'received');
  await assert.rejects(advance(r,receipt,'assign'),error('invalid_transition'));
  assert.equal(r.receiver.inspectForTest().audit.length,1);
});
test('operator mutation routes rejected across HTTP boundary',async t=>{
  const r=await setup(t);
  const reply=await fetch(r.http.origin+'/v1/operator/dispatch',{method:'POST',body:'{}'});
  assert.equal(reply.status,404);assert.equal(r.receiver.inspectForTest().count,0);
});
test('oversized request rejected by HTTP boundary before receiver logic',async t=>{
  const r=await setup(t);
  const reply=await fetch(r.http.origin+'/v1/sandbox/incidents',{method:'POST',body:'x'.repeat(9000)});
  assert.equal(reply.status,413);assert.equal(r.receiver.inspectForTest().count,0);
});

test('commercial-only contract enforced through the real sender/receiver boundary',async t=>{
  const r=await setup(t);
  for(const vehicleClass of ['car','suv','light_pickup']){
    await assert.rejects(r.sender.submit('a',{...fixture,vehicleClass}),error('commercial_vehicle_required'));
  }
  assert.equal(r.receiver.inspectForTest().count,0);
  const receipt=await r.sender.submit('a',fixture);
  assert.equal(receipt.driverTier,'commercial');
  assert.equal(r.receiver.inspectForTest().commercialCases[0].driverTier,'commercial');
  assert.equal((await r.sender.statusForOperator('opA',receipt.incidentId,actors.a.driverId)).driverTier,'commercial');
});
