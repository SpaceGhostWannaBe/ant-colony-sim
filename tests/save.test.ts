import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { bigColony, newColony, STATE_VERSION, tick } from '../src/sim/sim';
import { colonyFile, migrateState, readColonyFile } from '../src/app/save';
import { allLines, lineKey } from '../src/narration/lines';

describe('colony files', () => {
  it('round-trips a colony through a file', async () => {
    const s = newColony(3, 'fire');
    for (let i = 0; i < 3000; i++) tick(s);
    const back = await readColonyFile(await colonyFile(s));
    expect(back && back !== 'newer').toBeTruthy();
    const t = (back as { state: typeof s }).state;
    expect(t.tick).toBe(s.tick);
    expect(t.ants.length).toBe(s.ants.length);
    expect(t.world.chunks.size).toBe(s.world.chunks.size);
    const [k, c] = [...s.world.chunks.entries()][0];
    expect(t.world.chunks.get(k)!.data).toEqual(c.data);
    // The loaded colony keeps running.
    for (let i = 0; i < 500; i++) tick(t);
  });

  it('refuses a colony from a newer app, and upgrades an older one', async () => {
    const s = bigColony(4, 'harvester', 300);
    expect(migrateState({ ...s, version: STATE_VERSION + 1 })).toBeNull();
    const old = { ...s, version: 1 } as typeof s;
    delete (old as Partial<typeof s>).weather;
    delete (old as Partial<typeof s>).drops;
    const m = migrateState(old)!;
    expect(m.weather).toBe('auto');
    expect(m.drops).toEqual([]);
  });
});

describe('narration', () => {
  it('has a recording for every line', () => {
    const missing = allLines().filter((l) => !existsSync(`src/narration/clips/${lineKey(l)}.mp3`));
    expect(missing).toEqual([]);
  });
});
