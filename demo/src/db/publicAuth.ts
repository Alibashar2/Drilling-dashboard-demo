// Demo Edition replacement for upstream/src/db/auth.ts (swapped in at build time by vite.config.ts).
// Public access: every visitor is the same anonymous Viewer. There is no account, password, sign-up or sign-in,
// and the original application's authorization (repo.canWrite / guard) treats a Viewer as read-only everywhere.
// The original application's authentication is untouched: this file exists only in the demo project.
import type { Role, User } from '../../../upstream/src/lib/types';
import { READ_ONLY_MESSAGE } from '../readOnly';

export const PUBLIC_VISITOR: User = Object.freeze({ id: '00000000-0000-4000-8000-000000000000', email: 'visitor@demo', full_name: 'Conference visitor', role: 'viewer' as Role });

export async function needsSetup(): Promise<boolean> { return false; }
export async function currentSession(): Promise<User | null> { return PUBLIC_VISITOR; }
export async function signUp(_email: string, _password: string, _name: string): Promise<User> { throw new Error(READ_ONLY_MESSAGE); }
export async function signIn(_email: string, _password: string): Promise<User> { return PUBLIC_VISITOR; }
export async function signOut(): Promise<void> { /* nothing to sign out of */ }
export async function adminCreateUser(_actor: User, _email: string, _password: string, _name: string, _role: Role): Promise<User> { throw new Error(READ_ONLY_MESSAGE); }
