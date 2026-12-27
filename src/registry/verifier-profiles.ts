import fs from 'fs';
import path from 'path';
import type { VerifierProfile } from '../types/index.js';

/**
 * Public service profiles for independent verifiers.
 *
 * Profiles live in content/verifier-profiles.json and are compiled from each
 * verifier's public pages. They describe the verifier's own services; they are
 * not Factorium endorsements, partnerships, or verification of those services.
 */

let cachedProfiles: Record<string, VerifierProfile> | null = null;

export function getVerifierProfiles(): Record<string, VerifierProfile> {
  if (cachedProfiles !== null) return cachedProfiles;
  try {
    const filePath = path.resolve(process.cwd(), 'content', 'verifier-profiles.json');
    if (!fs.existsSync(filePath)) {
      cachedProfiles = {};
      return cachedProfiles;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    cachedProfiles = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, VerifierProfile>
      : {};
  } catch (err) {
    console.error('Failed to load verifier profiles:', err);
    cachedProfiles = {};
  }
  return cachedProfiles;
}

export function getVerifierProfile(verifierId: string): VerifierProfile | undefined {
  return getVerifierProfiles()[verifierId];
}
