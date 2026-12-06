import { describe,expect,it,vi } from 'vitest';
import { callEvents,callStatuses,callTransitions } from '@karigar/shared';
import { nextCallTime } from '../src/comms/timing';
import { enforceStartup,hashPassword,signWebhook,verifyPassword,verifyWebhook } from '../src/common/security';

describe('Call state machine',()=>{
  const allowed=[
    ['scheduled','dial','ringing'],['scheduled','opt_out','abandoned'],['ringing','answered','in_conversation'],
    ['ringing','no_answer','failed'],['ringing','busy','failed'],['in_conversation','completed','done'],
    ['failed','retry','scheduled'],['failed','cap_reached','abandoned'],
  ];
  for(const status of callStatuses)for(const event of callEvents) {
    it(status+' × '+event,()=>expect(callTransitions[status][event]).toBe(allowed.find(pair=>pair[0]===status&&pair[1]===event)?.[2]));
  }
});
describe('Call timing',()=>{
  const prefs={opt_out_calls:false,call_window_start:null,call_window_end:null,timezone:'Asia/Kolkata'};
  const quiet={start:'21:00',end:'08:00',tz:'Asia/Kolkata'};
  it('allows a call immediately during an open window',()=>{
    const now=new Date('2026-12-06T07:00:12Z');
    expect(nextCallTime(now,prefs,quiet)).toEqual(now);
  });
  it('moves a call past midnight and into the maker’s preferred window',()=>{
    expect(nextCallTime(new Date('2026-12-06T19:45:00Z'),{...prefs,call_window_start:'10:00',call_window_end:'13:00'},quiet)?.toISOString())
      .toBe('2026-12-07T04:30:00.000Z');
  });
  it('returns no time for opt-out and a wholly incompatible call window',()=>{
    const now=new Date('2026-12-06T07:00:00Z');
    expect(nextCallTime(now,{...prefs,opt_out_calls:true},quiet)).toBeNull();
    expect(nextCallTime(now,{...prefs,call_window_start:'23:00',call_window_end:'05:00'},quiet)).toBeNull();
  });
});
describe('Identity and simulation security',()=>{
  it('hashes passwords with Argon2id and a unique random salt',async()=>{
    const one=await hashPassword('an example password');
    const two=await hashPassword('an example password');
    expect(one).toMatch(/^argon2id\$/);expect(one).not.toBe(two);
    expect(await verifyPassword('an example password',one)).toBe(true);
    expect(await verifyPassword('a different password',one)).toBe(false);
  });
  it('rejects changed bytes and signatures older than 300 seconds',()=>{
    const body=Buffer.from('{"id":"fixture"}');
    const signed=signWebhook(body);
    expect(()=>verifyWebhook(body,signed)).not.toThrow();
    expect(()=>verifyWebhook(Buffer.from('{"id":"different"}'),signed)).toThrow(/invalid or expired/);
    expect(()=>verifyWebhook(body,signWebhook(body,Math.floor(Date.now()/1000)-301))).toThrow(/invalid or expired/);
  });
  it('requires explicit override for production simulation',()=>{
    vi.stubEnv('APP_ENV','production');vi.stubEnv('DEMO_OVERRIDE','false');
    try {expect(()=>enforceStartup()).toThrow(/simulation adapters/);}
    finally {vi.unstubAllEnvs();}
  });
});
