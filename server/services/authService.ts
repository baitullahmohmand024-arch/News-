import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
}

const DEFAULT_OWNER_EMAIL = 'baitullahmohmand024@gmail.com';

function loadFirebaseConfig(): FirebaseAppletConfig {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

export const firebaseAppletConfig = loadFirebaseConfig();

// Verifying Firebase ID tokens requires NO IAM role and works on Starter Tier projects.
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseAppletConfig.projectId });

const adminAuth = getAuth(adminApp);

export interface OwnerAuthContext {
  uid: string;
  email: string;
  idToken: string;
  uidLockedByEnv: boolean;
}

declare global {
  namespace Express {
    interface Request {
      owner?: OwnerAuthContext;
    }
  }
}

export function getConfiguredOwnerEmail(): string {
  return (process.env.OWNER_EMAIL?.trim() || DEFAULT_OWNER_EMAIL).toLowerCase();
}

export function getConfiguredOwnerUid(): string | null {
  const uid = process.env.OWNER_UID?.trim();
  return uid && uid.length > 0 ? uid : null;
}

export async function verifyOwnerToken(idToken: string): Promise<OwnerAuthContext> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  const email = (decoded.email ?? '').toLowerCase();
  const emailVerified = decoded.email_verified === true;

  if (!emailVerified || !email) {
    throw new Error('A verified Google account email is required.');
  }

  const configuredUid = getConfiguredOwnerUid();
  const configuredEmail = getConfiguredOwnerEmail();

  if (configuredUid) {
    if (decoded.uid !== configuredUid) {
      throw new Error('Access denied: this account is not the authorized owner UID.');
    }
  } else if (email !== configuredEmail) {
    throw new Error('Access denied: this account is not authorized to manage TrendPulse AI.');
  }

  return {
    uid: decoded.uid,
    email,
    idToken,
    uidLockedByEnv: Boolean(configuredUid),
  };
}

export async function requireOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Sign in with the owner Google account.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token.' });
    return;
  }

  try {
    req.owner = await verifyOwnerToken(token);
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or expired authentication token.';
    const status = message.startsWith('Access denied') ? 403 : 401;
    res.status(status).json({ error: message });
  }
}
