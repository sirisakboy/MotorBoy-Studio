const STATE_KEY = "sandbox-control:v1";
const RESOURCE_KEYS = Object.freeze(["activeCpuSeconds","memoryGbHours","creations","dataTransferGb","snapshotStorageGb","driveStorageGb","driveReadsGb","driveWritesGb"]);
const PERIODS = Object.freeze({activeCpuSeconds:"monthly",memoryGbHours:"monthly",creations:"monthly",dataTransferGb:"monthly",snapshotStorageGb:"lifetime",driveStorageGb:"lifetime",driveReadsGb:"monthly",driveWritesGb:"monthly"});
const json = (body,status=200) => new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const emptyState = () => ({lease:null,snapshot:null,usage:{},reservations:{},nonces:{}});
const finite = value => typeof value === "number" && Number.isFinite(value) && value >= 0;

function validateSnapshot(snapshot,now=Date.now()) {
  if (!snapshot || snapshot.status !== "verified" || !snapshot.limits) return "quota_snapshot_unverified";
  if (!Number.isFinite(Date.parse(snapshot.verifiedAt))) return "quota_snapshot_missing_timestamp";
  if (now-Date.parse(snapshot.verifiedAt)>35*86400000) return "quota_snapshot_stale";
  if (typeof snapshot.sourceUrl!=="string" || !/^https:\/\//i.test(snapshot.sourceUrl)) return "quota_snapshot_source_missing";
  const start=Date.parse(snapshot.periodStart), end=Date.parse(snapshot.periodEnd);
  if (!Number.isFinite(start)||!Number.isFinite(end)||end<=start||now<start||now>=end) return "quota_snapshot_period_invalid";
  for (const key of RESOURCE_KEYS) if (typeof snapshot.limits[key]!=="number"||!Number.isFinite(snapshot.limits[key])||snapshot.limits[key]<=0) return "quota_limit_missing_or_invalid";
  return null;
}
function periodKey(snapshot,key) {
  return PERIODS[key]==="lifetime" ? "lifetime" : "monthly:"+snapshot.periodStart+":"+snapshot.periodEnd;
}

function reconcileExpired(state,now) {
  let changed=false;
  for (const reservation of Object.values(state.reservations)) {
    if (reservation.status!=="reserved"||!Number.isFinite(reservation.expiresAt)||reservation.expiresAt>now) continue;
    for (const key of RESOURCE_KEYS) {
      const period=reservation.periods[key];
      state.usage[period]=state.usage[period]||{};
      state.usage[period][key]=(state.usage[period][key]||0)+(reservation.requested[key]||0);
    }
    reservation.status="reconciled";
    reservation.reconciledAt=now;
    changed=true;
  }
  if (state.lease&&state.lease.expiresAt<=now) {
    state.lease=null;
    changed=true;
  }
  return changed;
}

function totalsFor(state,period) {
  const totals={...(state.usage[period]||{})};
  for (const key of RESOURCE_KEYS) totals[key]=totals[key]||0;
  for (const item of Object.values(state.reservations)) {
    if (item.status!=="reserved") continue;
    for (const key of RESOURCE_KEYS) if (item.periods[key]===period) totals[key]+=item.requested[key]||0;
  }
  return totals;
}

export class SandboxControlPlane {
  constructor(ctx,env) { this.ctx=ctx; this.env=env; }
  async transact(mutator) {
    let result;
    await this.ctx.storage.transaction(async () => {
      const state=(await this.ctx.storage.get(STATE_KEY))||emptyState();
      const reconciled=reconcileExpired(state,Date.now());
      const outcome=mutator(state);
      result=outcome.result;
      if (outcome.write!==false||reconciled) await this.ctx.storage.put(STATE_KEY,state);
    });
    return result;
  }
  async fetch(request) {
    const url=new URL(request.url);
    let body={};
    try { if (request.method!=="GET") body=await request.json(); }
    catch { return json({ok:false,error:"invalid_json"},400); }

    if (url.pathname==="/__consume-nonce"&&request.method==="POST") {
      const nonce=body.nonce, now=Date.now();
      if (typeof nonce!=="string"||nonce.length<16||nonce.length>128) return json({ok:false,error:"invalid_nonce"},400);
      const ok=await this.transact(state=>{
        for (const [key,expiry] of Object.entries(state.nonces)) if (!Number.isFinite(expiry)||expiry<=now) delete state.nonces[key];
        if (state.nonces[nonce]) return {result:false,write:false};
        state.nonces[nonce]=now+300000;
        return {result:true};
      });
      return json({ok},ok?200:409);
    }

    if (url.pathname==="/v1/lease/acquire"&&request.method==="POST") {
      const {leaseId,ttlSeconds=2700}=body;
      if (typeof leaseId!=="string"||leaseId.length<16||!Number.isInteger(ttlSeconds)||ttlSeconds<1||ttlSeconds>2700) return json({ok:false,error:"invalid_lease_request"},400);
      const result=await this.transact(state=>{
        const now=Date.now();
        if (state.lease&&state.lease.expiresAt>now&&state.lease.leaseId!==leaseId) return {result:{ok:false,error:"sandbox_busy",expiresAt:state.lease.expiresAt},write:false};
        state.lease={leaseId,acquiredAt:now,expiresAt:now+ttlSeconds*1000};
        return {result:{ok:true,lease:state.lease}};
      });
      return json(result,result.ok?200:409);
    }

    if (url.pathname==="/v1/lease/release"&&request.method==="POST") {
      const result=await this.transact(state=>{
        if (!state.lease||state.lease.leaseId!==body.leaseId) return {result:{ok:false,error:"lease_not_owned"},write:false};
        state.lease=null;
        return {result:{ok:true}};
      });
      return json(result,result.ok?200:409);
    }

    if (url.pathname==="/v1/admin/quota-snapshot"&&request.method==="PUT") {
      const snapshot=body.snapshot, reason=validateSnapshot(snapshot);
      if (reason) return json({ok:false,error:reason},400);
      await this.transact(state=>{state.snapshot=snapshot;return {result:{ok:true,verifiedAt:snapshot.verifiedAt}};});
      return json({ok:true,verifiedAt:snapshot.verifiedAt});
    }

    if (url.pathname==="/v1/quota"&&request.method==="GET") {
      const result=await this.transact(state=>({result:{ok:true,snapshot:state.snapshot,lease:state.lease&&state.lease.expiresAt>Date.now()?state.lease:null,usage:state.usage,pendingReservations:Object.values(state.reservations).filter(x=>x.status==="reserved").length},write:false}));
      return json(result);
    }

    if (url.pathname==="/v1/usage/reserve"&&request.method==="POST") {
      const {reservationId,jobId,requested,leaseId}=body;
      if (typeof reservationId!=="string"||typeof jobId!=="string"||typeof leaseId!=="string"||!requested||typeof requested!=="object") return json({ok:false,error:"invalid_reservation"},400);
      const result=await this.transact(state=>{
        const now=Date.now(), reason=validateSnapshot(state.snapshot,now);
        if (reason) return {result:{ok:false,error:reason},write:false};
        if (!state.lease||state.lease.leaseId!==leaseId||state.lease.expiresAt<=now) return {result:{ok:false,error:"active_lease_required"},write:false};
        const existing=state.reservations[reservationId];
        if (existing) {
          if (existing.jobId!==jobId) return {result:{ok:false,error:"reservation_id_conflict"},write:false};
          return {result:{ok:true,reservation:existing,idempotent:true},write:false};
        }
        const normalized={}, periods={};
        for (const key of RESOURCE_KEYS) {
          const amount=requested[key]===undefined?0:requested[key];
          if (!finite(amount)) return {result:{ok:false,error:"invalid_usage_estimate",resource:key},write:false};
          normalized[key]=amount; periods[key]=periodKey(state.snapshot,key);
        }
        for (const key of RESOURCE_KEYS) {
          const totals=totalsFor(state,periods[key]), cap=state.snapshot.limits[key]*0.9;
          if (totals[key]+normalized[key]>cap) return {result:{ok:false,error:"quota_limit_would_be_exceeded",resource:key,cap},write:false};
        }
        const reservation={reservationId,jobId,status:"reserved",createdAt:now,expiresAt:state.lease.expiresAt,requested:normalized,periods};
        state.reservations[reservationId]=reservation;
        return {result:{ok:true,reservation}};
      });
      return json(result,result.ok?200:409);
    }

    if (url.pathname==="/v1/usage/commit"&&request.method==="POST") {
      const {reservationId,actual={}}=body;
      const result=await this.transact(state=>{
        const reservation=state.reservations[reservationId];
        if (!reservation) return {result:{ok:false,error:"reservation_not_found"},write:false};
        if (reservation.status==="committed") return {result:{ok:true,idempotent:true},write:false};
        if (reservation.status!=="reserved") return {result:{ok:false,error:"reservation_not_active"},write:false};
        let overrun=false;
        for (const key of RESOURCE_KEYS) {
          const estimate=reservation.requested[key], observed=actual[key];
          if (observed!==undefined&&observed!==null&&!finite(observed)) return {result:{ok:false,error:"invalid_actual_usage",resource:key},write:false};
          const consumed=observed===undefined||observed===null?estimate:Math.max(estimate,observed);
          if (consumed>estimate) overrun=true;
          const period=reservation.periods[key];
          state.usage[period]=state.usage[period]||{};
          state.usage[period][key]=(state.usage[period][key]||0)+consumed;
        }
        reservation.status="committed"; reservation.committedAt=Date.now(); reservation.overrun=overrun;
        return {result:{ok:true,overrun}};
      });
      return json(result,result.ok?200:409);
    }

    if (url.pathname==="/v1/usage/cancel"&&request.method==="POST") {
      const result=await this.transact(state=>{
        const reservation=state.reservations[body.reservationId];
        if (!reservation) return {result:{ok:false,error:"reservation_not_found"},write:false};
        if (reservation.status==="cancelled") return {result:{ok:true,idempotent:true},write:false};
        if (reservation.status!=="reserved") return {result:{ok:false,error:"reservation_not_active"},write:false};
        reservation.status="cancelled"; reservation.cancelledAt=Date.now();
        return {result:{ok:true}};
      });
      return json(result,result.ok?200:409);
    }
    return json({ok:false,error:"not_found"},404);
  }
}

async function sha256Hex(value) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function hmacHex(secret,value) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function safeEqual(a,b) {
  if (typeof a!=="string"||typeof b!=="string"||a.length!==b.length) return false;
  let diff=0; for(let i=0;i<a.length;i++) diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if (!["GET","POST","PUT"].includes(request.method)) return json({ok:false,error:"method_not_allowed"},405);
    const admin=url.pathname==="/v1/admin/quota-snapshot";
    const secret=admin?env.MB_SANDBOX_ADMIN_SECRET:env.MB_SANDBOX_CONTROL_SECRET;
    if (!secret) return json({ok:false,error:"control_plane_not_configured"},503);
    const timestamp=request.headers.get("x-mb-timestamp")||"", nonce=request.headers.get("x-mb-nonce")||"", supplied=request.headers.get("x-mb-signature")||"";
    const stamp=Number(timestamp);
    if (!Number.isFinite(stamp)||Math.abs(Date.now()-stamp)>300000) return json({ok:false,error:"request_timestamp_invalid"},401);
    if (nonce.length<16||nonce.length>128) return json({ok:false,error:"request_nonce_invalid"},401);
    const rawBody=request.method==="GET"?"":await request.text();
    if (rawBody.length>32768) return json({ok:false,error:"request_too_large"},413);
    const canonical=[timestamp,nonce,request.method,url.pathname,await sha256Hex(rawBody)].join("\n");
    const expected=await hmacHex(secret,canonical);
    if (!safeEqual(supplied.toLowerCase(),expected)) return json({ok:false,error:"signature_invalid"},401);
    const stub=env.SANDBOX_CONTROL.get(env.SANDBOX_CONTROL.idFromName("motorboy-sandbox-control-v1"));
    const nonceResponse=await stub.fetch("https://control.internal/__consume-nonce",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({nonce})});
    if (!nonceResponse.ok) return json({ok:false,error:"request_replayed"},409);
    const forwarded=new Request("https://control.internal"+url.pathname,{method:request.method,headers:{"content-type":"application/json"},...(request.method==="GET"?{}:{body:rawBody})});
    return stub.fetch(forwarded);
  }
};
