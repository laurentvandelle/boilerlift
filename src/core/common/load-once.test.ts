import { describe, expect, test } from 'vitest';
import { loadOnce } from '#src/core/common/load-once';

describe('loadOnce', () => {
  test('Should load each folder once, before any is asked for, when targets share a folder', async () => {
    const loads: string[] = [];
    const load = (dir: string): Promise<string[]> => {
      loads.push(dir);
      return Promise.resolve([`${dir}/a`]);
    };

    const loaded = await loadOnce(['dev', 'prod', 'dev'], load);

    expect([await loaded('dev'), await loaded('prod'), loads]).toEqual([['dev/a'], ['prod/a'], ['dev', 'prod']]);
  });
});
