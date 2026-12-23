import { describe, expect, it, vi } from 'vitest';
import { Carry, Stage, Task } from '../src/sim/types';
import { bigColony, releaseStaleClaims } from '../src/sim/sim';

describe('brood and corpse claims', () => {
  it('releases a claim whose nurse is gone, dead, or no longer fetching it', () => {
    const s = bigColony(11, 'harvester');
    const pupa = s.brood.find((b) => b.stage === Stage.Pupa) ?? s.brood[0];
    const [nurse, other] = s.ants.filter((a) => a.task !== Task.Dead && a.caste !== undefined).slice(1, 3);

    // A nurse on her way to fetch it keeps the claim.
    pupa.carried = nurse.id;
    nurse.task = Task.Nurse;
    nurse.phase = 3;
    nurse.carryRef = pupa.id;
    nurse.carry = Carry.None;
    releaseStaleClaims(s);
    expect(pupa.carried).toBe(nurse.id);

    // Led away by a student: she is idle now, but carryRef was left behind.
    nurse.task = Task.Idle;
    nurse.phase = 0;
    releaseStaleClaims(s);
    expect(pupa.carried).toBe(0);

    // The claimer was removed (for example when the colony was rescaled).
    pupa.carried = 987654321;
    releaseStaleClaims(s);
    expect(pupa.carried).toBe(0);

    // A nurse actually holding it keeps the claim.
    pupa.carried = other.id;
    other.carryRef = pupa.id;
    other.carry = Carry.Pupa;
    releaseStaleClaims(s);
    expect(pupa.carried).toBe(other.id);
  });

  it('releases a corpse claimed by an undertaker who is gone', () => {
    const s = bigColony(12, 'harvester');
    const corpse = s.ants[5];
    corpse.task = Task.Dead;
    corpse.path = Math.max(1, corpse.path);
    corpse.carryRef = 987654321;
    releaseStaleClaims(s);
    expect(corpse.carryRef).toBe(0);
  });
});

describe('teacher settings', () => {
  it('does not save values that came from the class link unless the teacher changes them', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('location', { search: '?rewind=off&tools=off&maxspeed=5', href: 'http://x/' });
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    vi.resetModules();
    const m = await import('../src/app/settings');
    expect(m.settings().rewind).toBe(false);

    // Opening the teacher panel sends the whole form back unchanged.
    m.saveSettings({ ...m.settings() });
    expect(store.get('antTeacherSettings')).toBeUndefined();

    // Changing one box saves only that box.
    m.saveSettings({ ...m.settings(), calm: true });
    expect(JSON.parse(store.get('antTeacherSettings')!)).toEqual({ calm: true });
    vi.unstubAllGlobals();
  });

  it('a class link carries every setting, whatever is saved on the computer that opens it', async () => {
    const store = new Map([['antTeacherSettings', JSON.stringify({ k2: true, rewind: false, stopDay: 30, maxSpeed: 2 })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} });
    vi.stubGlobal('location', { search: '' });
    vi.resetModules();
    const made = await import('../src/app/settings');
    for (const s of [made.DEFAULTS, { ...made.DEFAULTS, k2: true, tools: false, sound: true, maxSpeed: 5, stopDay: 12, outline: false, calm: true }]) {
      vi.stubGlobal('location', { search: made.settingsLink('', s, { start: 'big' }) });
      vi.resetModules();
      expect((await import('../src/app/settings')).settings()).toEqual(s);
    }
    vi.unstubAllGlobals();
  });
});
