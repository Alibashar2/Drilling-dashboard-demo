// The original tests open files relative to their project folder (e.g. supabase/migrations/...). In the demo
// project that folder is ./upstream, so they run from there.
import { resolve } from 'node:path';
process.chdir(resolve(__dirname, '../../upstream'));
