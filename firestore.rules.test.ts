import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
) as {
  entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number; pattern?: string; enum?: unknown[] }> }>;
  firestore: Record<string, { schema: { $ref: string } }>;
};

const rulesFile = fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))
  ? 'firestore.rules'
  : 'DRAFT_firestore.rules';
const rulesText = fs.readFileSync(path.resolve(process.cwd(), rulesFile), 'utf8');

function validateBlueprintId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

test('Phase 0 Security TDD: Global safety net, rules version, and every blueprint collection has a match block', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Every collection path in firebase-blueprint.json must be secured
  assert.match(rulesText, /match \/admins\/\{userId\}/);
  assert.match(rulesText, /match \/users\/\{userId\}/);
  assert.match(rulesText, /match \/private\/\{docId\}/);
  assert.match(rulesText, /match \/voiceDrafts\/\{draftId\}/);
  assert.match(rulesText, /match \/clinicConfigs\/\{facilityId\}/);
  assert.match(rulesText, /match \/workflowHistory\/\{workflowId\}/);
  assert.equal(Object.keys(blueprint.firestore).length, 6);
});

test('Dirty Dozen #1–#4: Identity spoofing, admin self-assignment, shadow fields, and unverified email spoofing are denied', () => {
  // #1 Identity spoofing: ownerId / uid must match userId and request.auth.uid on create
  assert.match(rulesText, /incoming\(\)\.uid == request\.auth\.uid/);
  assert.match(rulesText, /incoming\(\)\.ownerId == request\.auth\.uid/);

  // #2 Self-assigned admin blocked completely
  assert.match(rulesText, /match \/admins\/\{userId\}[\s\S]*allow create, update, delete: if false;/);

  // #3 Shadow / Ghost field injection blocked by hasOnly on create and affectedKeys().hasOnly on update
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesText, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);

  // #4 Email spoofing with email_verified: false blocked by isVerifiedUser()
  assert.match(rulesText, /function isVerifiedUser\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;\s*\}/);
  assert.match(rulesText, /function isAdmin\(\)\s*\{\s*return isVerifiedUser\(\)/);
});

test('Dirty Dozen #5–#8: PII isolation, ID poisoning, oversized string DoW, and unbounded array violations are denied', () => {
  // #5 PII split collection denies list and restricts get to owner/admin
  assert.match(rulesText, /match \/private\/\{docId\}[\s\S]*allow get: if isVerifiedUser\(\) && isValidId\(userId\) && docId == 'account' && \(isOwner\(userId\) \|\| isAdmin\(\)\);[\s\S]*allow list: if false;/);

  // #6 ID poisoning rejected by regex + <= 128 bytes
  assert.equal(validateBlueprintId('a'.repeat(200)), false);
  assert.equal(validateBlueprintId('bad!@#id'), false);
  assert.equal(validateBlueprintId('draft-valid_01'), true);
  assert.match(rulesText, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // #7 Oversized string utterance > 1000 rejected (synchronized verbatim with blueprint)
  assert.equal(blueprint.entities.VoiceDraft.properties.utterance.maxLength, 1000);
  assert.match(rulesText, /data\.utterance\.size\(\) <= 1000/);

  // #8 Total Array Guard: bounded size <= 10 and index 0 type checked
  assert.match(rulesText, /data\.labTests is list[\s\S]*data\.labTests\.size\(\) <= 10[\s\S]*data\.labTests\[0\] is string/);
});

test('Dirty Dozen #9–#12: Timestamp forgery, immutable fields, terminal state locking, and list scraping are denied', () => {
  // #9 Server timestamp enforced via request.time
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);

  // #10 Immutable fields enforced on update
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rulesText, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);

  // #11 Terminal state locking on voiceDrafts (ARCHIVED) and workflowHistory (COMPLETED/CANCELLED)
  assert.match(rulesText, /existing\(\)\.syncStatus != 'ARCHIVED'/);
  assert.match(rulesText, /!\(existing\(\)\.status in \['COMPLETED', 'CANCELLED'\]\)/);

  // #12 Secure list queries explicitly check resource.data.ownerId == request.auth.uid (zero DB reads, zero blanket list)
  assert.doesNotMatch(rulesText, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
  assert.match(rulesText, /allow list: if isVerifiedUser\(\) && resource\.data\.ownerId == request\.auth\.uid;/);
});

test('UserProfile preferredTheme enum is synchronized verbatim between blueprint and firestore.rules', () => {
  assert.deepEqual(blueprint.entities.UserProfile.properties.preferredTheme.enum, [
    'clinic-clinical',
    'high-contrast',
  ]);
  assert.match(
    rulesText,
    /data\.preferredTheme in \['clinic-clinical', 'high-contrast'\]/
  );
  assert.match(rulesText, /'preferredTheme',\s*'updatedAt'/);
});
