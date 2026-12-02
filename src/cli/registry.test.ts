import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { COMMANDS } from '#src/cli/registry';

describe('COMMANDS', () => {
  test.each(COMMANDS.map(({ name }) => name.replaceAll(' ', '-')))(
    'Should keep the command, its render, its model and its test in commands/%s when it is registered',
    (name) => {
      const folder = join(__dirname, 'commands', name);

      const files = readdirSync(folder).sort();

      expect(files).toEqual([`${name}.command.test.ts`, `${name}.command.ts`, `${name}.model.ts`, `${name}.render.ts`]);
    },
  );
});
