"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createVercelSandboxAdapter } = require("../core/sandbox/vercel-adapter.js");

function dependencies(overrides = {}) {
  const { controlPlane: controlOverrides, ...otherOverrides } = overrides;
  const calls = {
    created:0, ran:0, stopped:0, committed:0, released:0,
    acquired:0, reserved:0, command:null, options:null, commit:null
  };
  const controlPlane = {
    acquireLease: async () => {
      calls.acquired += 1;
      return { ok:true, lease:{ leaseId:"test-lease-0123456789" } };
    },
    releaseLease: async () => { calls.released += 1; return {ok:true}; },
    reserveUsage: async entry => {
      calls.reserved += 1;
      calls.reservation = entry;
      return {ok:true,reservation:{reservationId:entry.reservationId}};
    },
    commitUsage: async entry => {
      calls.committed += 1;
      calls.commit = entry;
      return {ok:true};
    },
    ...controlOverrides
  };
  const deps = {
    isEnabled:()=>true,
    controlPlane,
    makeReservationId:()=>"reservation-0123456789",
    createSandbox:async options=>{
      calls.created += 1;
      calls.options=options;
      return {
        activeCpuUsageMs:1000,
        networkTransfer:{ingress:10,egress:20},
        runCommand:async command=>{
          calls.ran += 1;
          calls.command=command;
          return {exitCode:0,stdout:async()=>"v24.0.0",stderr:async()=>""};
        },
        stop:async()=>{calls.stopped += 1;}
      };
    },
    ...otherOverrides
  };
  return {deps,calls};
}

test("adapter remains disabled unless explicitly enabled",async()=>{
  const {deps,calls}=dependencies({isEnabled:()=>false});
  const result=await createVercelSandboxAdapter(deps).run("node-version");
  assert.deepEqual(result,{ok:false,reason:"vercel_sandbox_disabled"});
  assert.equal(calls.created,0);
  assert.equal(calls.acquired,0);
});

test("adapter rejects arbitrary commands before acquiring a lease",async()=>{
  const {deps,calls}=dependencies();
  const result=await createVercelSandboxAdapter(deps).run("shell");
  assert.equal(result.reason,"job_not_allowlisted");
  assert.equal(calls.created,0);
  assert.equal(calls.acquired,0);
});

test("adapter releases lease when durable quota reservation is rejected",async()=>{
  const error=Object.assign(new Error("quota blocked"),{status:409,code:"quota_snapshot_unverified"});
  const {deps,calls}=dependencies({controlPlane:{reserveUsage:async()=>{throw error;}}});
  const result=await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason,"quota_snapshot_unverified");
  assert.equal(calls.created,0);
  assert.equal(calls.released,1);
  assert.equal(calls.committed,0);
});

test("adapter does not create a VM when the distributed lease is unavailable",async()=>{
  const {deps,calls}=dependencies({controlPlane:{acquireLease:async()=>null}});
  const result=await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.reason,"sandbox_busy");
  assert.equal(calls.created,0);
  assert.equal(calls.released,0);
});

test("adapter reserves quota before creating VM and commits after stopping it",async()=>{
  const {deps,calls}=dependencies();
  const result=await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.ok,true);
  assert.equal(result.stdout,"v24.0.0");
  assert.equal(calls.acquired,1);
  assert.equal(calls.reserved,1);
  assert.equal(calls.created,1);
  assert.equal(calls.ran,1);
  assert.equal(calls.stopped,1);
  assert.equal(calls.committed,1);
  assert.equal(calls.released,1);
  assert.deepEqual(calls.options.resources,{vcpus:1});
  assert.equal(calls.options.timeout,600000);
  assert.equal(calls.options.networkPolicy,"deny-all");
  assert.equal(calls.options.persistent,false);
  assert.deepEqual(calls.command,{
    cmd:"node",args:["--version"],cwd:"/vercel/sandbox",timeoutMs:600000
  });
  assert.equal(calls.reservation.requested.activeCpuSeconds,600);
  assert.equal(calls.reservation.requested.memoryGbHours,1/3);
  assert.equal(calls.commit.actual.activeCpuSeconds,1);
});

test("adapter retains lease until TTL when stopping the VM fails",async()=>{
  const {deps,calls}=dependencies({
    createSandbox:async()=>({
      runCommand:async()=>({exitCode:0,stdout:async()=>"",stderr:async()=>""}),
      stop:async()=>{calls.stopped += 1;throw new Error("stop failed");}
    })
  });
  await assert.rejects(()=>createVercelSandboxAdapter(deps).run("node-version"),/stop failed/);
  assert.equal(calls.stopped,1);
  assert.equal(calls.committed,1);
  assert.equal(calls.released,0);
});

test("adapter retains lease when usage commit fails",async()=>{
  const {deps,calls}=dependencies({
    controlPlane:{commitUsage:async()=>{throw new Error("usage store unavailable");}}
  });
  await assert.rejects(()=>createVercelSandboxAdapter(deps).run("node-version"),/usage store unavailable/);
  assert.equal(calls.stopped,1);
  assert.equal(calls.released,0);
});

test("adapter retains lease when sandbox creation result is ambiguous",async()=>{
  const {deps,calls}=dependencies({
    createSandbox:async()=>{throw new Error("provider timeout");}
  });
  await assert.rejects(()=>createVercelSandboxAdapter(deps).run("node-version"),/provider timeout/);
  assert.equal(calls.committed,1);
  assert.equal(calls.released,0);
});

test("adapter records reserved usage and stops VM after command failure",async()=>{
  const {deps,calls}=dependencies({
    createSandbox:async()=>({
      runCommand:async()=>({exitCode:2,stdout:async()=>"",stderr:async()=>"failed"}),
      stop:async()=>{calls.stopped += 1;}
    })
  });
  const result=await createVercelSandboxAdapter(deps).run("node-version");
  assert.equal(result.ok,false);
  assert.equal(result.reason,"command_failed");
  assert.equal(calls.stopped,1);
  assert.equal(calls.committed,1);
  assert.equal(calls.released,1);
});
