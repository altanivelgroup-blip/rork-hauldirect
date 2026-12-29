import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createSandboxSender } from './sender.mjs';
import { MODE, FIXTURE, PATHS, PARTNER, decodeBody, signedResponse } from './protocol.mjs';

const key=randomBytes(32), origin='http://127.0.0.1:43210', incidentId='sim-'+'a'.repeat(32);
const actor={uid:'test-auth-a',role:'driver',tenantId:'test-company-a',driverId:'test-driver-a',active:true};
const input={mode:MODE,requestId:'test-request-a',category:'tire',vehicleClass:'class3_5_dually_hotshot',hasTrailer:true,locationFixture:FIXTURE};
const validReceipt=()=>({mode:MODE,driverTier:'commercial',incidentId,state:'received',version:1,history:[{step:'received',at:Date.now()}]});
const errCode=code=>e=>e?.code===code;
function harness(overrides={}) {
  const calls=[];
  const sender=createSandboxSender({
    origin,secret:key,isEnabled:()=>true,authorizeSession:async()=>actor,
    request:async(url,init)=>{
      const path=new URL(url).pathname;
      calls.push({url,init,body:decodeBody(init.body)});
      return signedResponse({path,key,auth:{partner:PARTNER,nonce:init.headers.get('x-hd-nonce')},status:200,value:validReceipt()});
    }, ...overrides,
  });
  return {sender,calls};
}
test('default outbound switch is OFF',async()=>{
  const s=createSandboxSender({origin,secret:key,authorizeSession:async()=>actor,request:()=>assert.fail()});
  await assert.rejects(s.submit('session',input),errCode('outbound_disabled'));
});
for(const url of ['https://rork-veloz-sos-2-0.vercel.app','http://localhost:4321','http://127.0.0.1:42/path','http://127.0.0.1:42?x=1','http://127.0.0.1.evil.test:42','http://127.0.0.1:99999','http://127.0.0.1:0']){
  test('external or invalid receiver rejected: '+url,()=>assert.throws(()=>harness({origin:url})));
}
test('weak shared secret rejected',()=>assert.throws(()=>harness({secret:Buffer.alloc(10)}),errCode('invalid_service_secret')));
test('no auth resolver fails closed',()=>assert.throws(()=>harness({authorizeSession:undefined}),errCode('authorization_not_configured')));
test('driver identity is derived by server, never accepted in intake',async()=>{
  const h=harness();const r=await h.sender.submit('session',input);
  assert.equal(r.mode,MODE);assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].body.driverTier,'commercial');
  assert.equal(h.calls[0].body.driverId,actor.driverId);
  assert.equal(h.calls[0].body.tenantId,actor.tenantId);
  assert.equal(h.calls[0].url,origin+PATHS.submit);
  assert.equal(h.calls[0].init.redirect,'error');
});
for(const value of [null,{...actor,active:false},{...actor,role:'guest'},{...actor,role:'operator'},{...actor,driverId:'real-driver'}]){
  test('unauthorized actor cannot send: '+JSON.stringify(value),async()=>{
    const h=harness({authorizeSession:async()=>value});
    await assert.rejects(h.sender.submit('session',input));
    assert.equal(h.calls.length,0);
  });
}
for(const value of [
  {...input,mode:'live'}, {...input,tenantId:'test-other'}, {...input,driverId:'test-other'},
  {...input,phone:'not-allowed'}, {...input,latitude:36},
  {...input,locationFixture:'gps'}, {...input,category:'9-1-1'},
  {...input,vehicleClass:'unknown'}, {...input,requestId:'not-test-id'}, {...input,hasTrailer:'true'}
]){
  test('unsafe/non-fixture intake refused without sending: '+JSON.stringify(value),async()=>{
    const h=harness();await assert.rejects(h.sender.submit('session',value));assert.equal(h.calls.length,0);
  });
}
test('operator status uses a server-authorized driver membership',async()=>{
  const operator={uid:'test-owner-a',tenantId:actor.tenantId,role:'operator',active:true};
  const h=harness({authorizeSession:async()=>operator,canOperatorViewDriver:async(a,id)=>a===operator&&id===actor.driverId});
  const receipt=await h.sender.statusForOperator('session',incidentId,actor.driverId);
  assert.equal(receipt.driverTier,'commercial');
  assert.equal(h.calls[0].body.driverId,actor.driverId);
  assert.equal(h.calls[0].body.tenantId,actor.tenantId);
  await assert.rejects(h.sender.statusForOperator('session',incidentId,'test-other'),errCode('not_authorized'));
  assert.equal(h.calls.length,1);
});
test('driver may not use operator status path',async()=>{
  const h=harness({canOperatorViewDriver:async()=>true});
  await assert.rejects(h.sender.statusForOperator('session',incidentId,actor.driverId),errCode('operator_required'));
  assert.equal(h.calls.length,0);
});
test('auth state is rechecked before sending after asynchronous membership lookup',async()=>{
  let enabled=true;
  const h=harness({isEnabled:()=>enabled,authorizeSession:async()=>({uid:'test-owner',tenantId:actor.tenantId,role:'operator',active:true}),
    canOperatorViewDriver:async()=>{enabled=false;return true;}});
  await assert.rejects(h.sender.statusForOperator('session',incidentId,actor.driverId),errCode('outbound_disabled'));
  assert.equal(h.calls.length,0);
});
test('transport timeout/error never invents confirmed receipt',async()=>{
  const h=harness({request:async()=>{throw new Error('network');}});
  await assert.rejects(h.sender.submit('session',input),errCode('delivery_unconfirmed'));
});
test('unsigned HTTP success never interpreted as acknowledgement',async()=>{
  const h=harness({request:async()=>new Response(JSON.stringify(validReceipt()),{status:200})});
  await assert.rejects(h.sender.submit('session',input),errCode('unverified_response'));
});
test('signed response with invalid or skipped status sequence refused',async()=>{
  const h=harness({request:async(url,init)=>signedResponse({path:new URL(url).pathname,key,
    auth:{partner:PARTNER,nonce:init.headers.get('x-hd-nonce')},status:200,
    value:{...validReceipt(),state:'assigned',version:1}})});
  await assert.rejects(h.sender.submit('session',input),errCode('invalid_receipt'));
});
test('signed response for a different incident rejected',async()=>{
  const h=harness();await assert.rejects(h.sender.statusForDriver('session','sim-'+'b'.repeat(32)),errCode('wrong_incident'));
});
test('response body signature is bound to the individual request nonce',async()=>{
  const h=harness({request:async(url)=>signedResponse({path:new URL(url).pathname,key,
    auth:{partner:PARTNER,nonce:'1'.repeat(32)},status:200,value:validReceipt()})});
  await assert.rejects(h.sender.submit('session',input),errCode('unverified_response'));
});
test('oversized receiver response rejected without processing',async()=>{
  const h=harness({request:async()=>new Response('x'.repeat(9000))});
  await assert.rejects(h.sender.submit('session',input),errCode('response_too_large'));
});
test('stale receipt rejected instead of rolling status backwards',async()=>{
  const at=Date.now();let next=2;
  const h=harness({request:async(url,init)=>{
    const history=[{step:'received',at},{step:'acknowledged',at:at+1}].slice(0,next);
    return signedResponse({path:new URL(url).pathname,key,auth:{partner:PARTNER,nonce:init.headers.get('x-hd-nonce')},
      status:200,value:{mode:MODE,driverTier:'commercial',incidentId,state:history.at(-1).step,version:next--,history}});
  }});
  await h.sender.statusForDriver('session',incidentId);
  await assert.rejects(h.sender.statusForDriver('session',incidentId),errCode('stale_receipt'));
});
test('conflicting authenticated history rejected',async()=>{
  let time=Date.now();
  const h=harness({request:async(url,init)=>signedResponse({path:new URL(url).pathname,key,
    auth:{partner:PARTNER,nonce:init.headers.get('x-hd-nonce')},status:200,
    value:{...validReceipt(),history:[{step:'received',at:time++}]}})});
  await h.sender.statusForDriver('session',incidentId);
  await assert.rejects(h.sender.statusForDriver('session',incidentId),errCode('conflicting_receipt_history'));
});

for(const vehicleClass of ['car','suv','light_pickup']){
  test('commercial sender rejects passenger operating equipment: '+vehicleClass,async()=>{
    const h=harness();await assert.rejects(h.sender.submit('session',{...input,vehicleClass}),errCode('commercial_vehicle_required'));
    assert.equal(h.calls.length,0);
  });
}
for(const vehicleClass of ['class3_5_dually_hotshot','box_truck','class7_8_semi']){
  test('sender derives commercial tier for '+vehicleClass,async()=>{
    const h=harness();const receipt=await h.sender.submit('session',{...input,vehicleClass});
    assert.equal(h.calls[0].body.vehicleClass,vehicleClass);
    assert.equal(h.calls[0].body.driverTier,'commercial');
    assert.equal(receipt.driverTier,'commercial');
  });
}
test('client cannot specify or override a service tier',async()=>{
  const h=harness();
  await assert.rejects(h.sender.submit('session',{...input,driverTier:'consumer'}),errCode('invalid_schema'));
  await assert.rejects(h.sender.submit('session',{...input,driverTier:'commercial'}),errCode('invalid_schema'));
  assert.equal(h.calls.length,0);
});
test('even a signed consumer-tier receipt is rejected',async()=>{
  const h=harness({request:async(url,init)=>signedResponse({path:new URL(url).pathname,key,
    auth:{partner:PARTNER,nonce:init.headers.get('x-hd-nonce')},status:200,value:{...validReceipt(),driverTier:'consumer'}})});
  await assert.rejects(h.sender.submit('session',input),errCode('invalid_receipt'));
});
