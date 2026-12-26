// A photo's fingerprint: the first 8 hex digits of its SHA-256, or '' if it isn't there.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const pictureMark = (dir) => (path) => {
  const file = join(dir, path);
  return existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8) : '';
};
