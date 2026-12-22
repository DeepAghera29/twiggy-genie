/**
 * Vite 5 (used by Vitest 2) predates `node:sqlite` and does not list it as a
 * Node builtin, so importing it directly from a module under test fails with
 * "Failed to load url sqlite". The test config aliases `node:sqlite` to this
 * file, which loads the real builtin through Node's own resolver.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sqlite = require('node:sqlite') as typeof import('node:sqlite');

export const DatabaseSync = sqlite.DatabaseSync;
export default sqlite;
