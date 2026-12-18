// Mac App Store: after mas.yml has uploaded a build, makes the App Store version for it and submits it for
// review, released automatically once Apple approves it. Run by .github/workflows/mas.yml:
//   node scripts/channels/appstore.mjs <x.y.z> [--dry-run]
// Environment: APPLE_API_KEY_P8, APPLE_API_KEY_ID, APPLE_API_ISSUER (an App Store Connect team key with the
// App Manager role; Developer can upload but not submit). --dry-run only reads and prints what it would do.
// Steps: wait until Apple has processed the build → take the editable version (renaming it) or create one →
// attach the build → What's New from CHANGELOG.md (scripts/channels/notes.mjs) → release after approval →
// submit for review.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { storeNotes } from './notes.mjs';
import { fetchRetry, safeToRepeat } from './retry.mjs';

const APP_ID = '6840217110'; // Cutout Image Editor in App Store Connect
const API = 'https://api.appstoreconnect.apple.com/v1';
const [version, flag] = process.argv.slice(2);
const dry = flag === '--dry-run';
if (!/^\d+\.\d+\.\d+$/.test(version || '')) { console.error('usage: node scripts/channels/appstore.mjs <x.y.z> [--dry-run]'); process.exit(1); }
const { APPLE_API_KEY_P8: P8, APPLE_API_KEY_ID: KID, APPLE_API_ISSUER: ISS } = process.env;
if (!P8 || !KID || !ISS) throw new Error('APPLE_API_KEY_P8, APPLE_API_KEY_ID and APPLE_API_ISSUER are needed');

const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const data = b64({ alg: 'ES256', kid: KID, typ: 'JWT' }) + '.' + b64({ iss: ISS, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  const sig = crypto.sign('sha256', Buffer.from(data), { key: P8, dsaEncoding: 'ieee-p1363' });
  return data + '.' + sig.toString('base64url');
}
// GETs and PATCHes (which set a value) are retried on server errors (retry.mjs); POSTs, which create a
// version, a review submission or an item in it, are not.
async function api(method, path, body) {
  const r = await fetchRetry(path.startsWith('http') ? path : API + path, {
    method, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  }, { retry: safeToRepeat(method), label: `${method} ${path.split('?')[0]}` });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
  return text ? JSON.parse(text) : {};
}
const write = async (what, method, path, body) => {
  if (dry) { console.log(`[dry run] would ${what}`); return { data: { id: '(dry run)' } }; }
  console.log(what);
  return api(method, path, body);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1. The build mas.yml uploaded (CFBundleShortVersionString = version), once Apple has processed it
let build;
for (let i = 0; ; i++) {
  const r = await api('GET', `/builds?filter[app]=${APP_ID}&filter[preReleaseVersion.version]=${version}&filter[preReleaseVersion.platform]=MAC_OS&sort=-uploadedDate&limit=1`);
  build = r.data[0];
  const state = build?.attributes.processingState;
  if (state === 'VALID') break;
  if (state === 'FAILED' || state === 'INVALID') throw new Error(`Build ${version} is ${state} in App Store Connect`);
  if (dry || i >= 90) { if (dry) { console.log(`[dry run] build ${version}: ${state || 'not uploaded yet'}`); break; } throw new Error(`Build ${version} still not processed after 45 minutes`); }
  console.log(`Waiting for Apple to process build ${version} (${state || 'not listed yet'})…`);
  await sleep(30000);
}
if (build) console.log(`Build ${version}: ${build.id}, ${build.attributes.processingState}`);

// 2. The App Store version: an editable one is reused (renamed), otherwise a new one
const EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'];
const versions = (await api('GET', `/apps/${APP_ID}/appStoreVersions?filter[platform]=MAC_OS&limit=10`)).data;
const stateOf = v => v.attributes.appVersionState || v.attributes.appStoreState;
for (const v of versions) console.log(`Version ${v.attributes.versionString}: ${stateOf(v)}`);
const busy = versions.find(v => ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE', 'PROCESSING_FOR_DISTRIBUTION', 'WAITING_FOR_EXPORT_COMPLIANCE'].includes(stateOf(v)) && v.attributes.versionString !== version);
if (busy) throw new Error(`Version ${busy.attributes.versionString} is ${stateOf(busy)}: Apple takes one version at a time. Release it or remove it from review in App Store Connect, then rerun this job.`);
let ver = versions.find(v => EDITABLE.includes(stateOf(v)));
const already = versions.find(v => v.attributes.versionString === version && !EDITABLE.includes(stateOf(v)));
if (already) { console.log(`Version ${version} is already ${stateOf(already)}; nothing to do.`); process.exit(0); }
const attributes = { versionString: version, releaseType: 'AFTER_APPROVAL' };
if (ver) await write(`rename version ${ver.attributes.versionString} to ${version}, release after approval`, 'PATCH', `/appStoreVersions/${ver.id}`, { data: { type: 'appStoreVersions', id: ver.id, attributes } });
else ver = (await write(`create version ${version}, release after approval`, 'POST', '/appStoreVersions', {
  data: { type: 'appStoreVersions', attributes: { platform: 'MAC_OS', ...attributes }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } },
})).data;

// 3. Attach the build
if (build) await write(`attach build ${build.id}`, 'PATCH', `/appStoreVersions/${ver.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
// Export compliance: Info.plist says ITSAppUsesNonExemptEncryption = false (HTTPS only), but App Store Connect
// sometimes still shows the build as Missing Compliance (2.1.0 did), which blocks the submission. Give the same answer.
if (build && build.attributes.usesNonExemptEncryption == null) await write('answer export compliance: no non-exempt encryption (as Info.plist says)', 'PATCH', `/builds/${build.id}`, { data: { type: 'builds', id: build.id, attributes: { usesNonExemptEncryption: false } } });

// 4. What's New (every localization; the listing is English only)
const notes = storeNotes(fs.readFileSync('CHANGELOG.md', 'utf8') /* the release tag's, from the working folder */, version, 'mac', 4000);
console.log(`What's New:\n${notes}\n`);
const locs = ver.id === '(dry run)' ? [] : (await api('GET', `/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data;
for (const l of locs) {
  try {
    await write(`set What's New (${l.attributes.locale})`, 'PATCH', `/appStoreVersionLocalizations/${l.id}`, { data: { type: 'appStoreVersionLocalizations', id: l.id, attributes: { whatsNew: notes } } });
  } catch (e) {
    // An app's first version has no What's New: Apple answers 409 "Attribute 'whatsNew' cannot be edited" (2.1.0)
    if (!/\b409\b[\s\S]*whatsNew/.test(e.message)) throw e;
    console.log(`What's New left out (${l.attributes.locale}): Apple takes none on an app's first version.`);
  }
}

// 5. Submit for review. A rejected version stays in the submission Apple rejected (state UNRESOLVED_ISSUES) and
// can't be added to another one (409 ITEM_PART_OF_ANOTHER_SUBMISSION, 2.3.6): resubmit that submission, as
// App Store Connect's Resubmit to App Review does. Otherwise reuse a submission started but not sent, or start one.
const holding = async state => {
  for (const s of (await api('GET', `/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=MAC_OS&filter[state]=${state}`)).data) {
    const its = (await api('GET', `/reviewSubmissions/${s.id}/items?include=appStoreVersion`)).data;
    if (its.some(i => i.relationships?.appStoreVersion?.data?.id === ver.id)) return s;
  }
};
// Only reads; if Apple refuses the lookup, carry on as before rather than stop the release here.
const rejected = ver.id === '(dry run)' ? undefined : await holding('UNRESOLVED_ISSUES').catch(e => { console.log(`Could not look for a rejected submission: ${e.message}`); });
if (rejected) {
  await write(`resubmit ${version} in the rejected review submission ${rejected.id}`, 'PATCH', `/reviewSubmissions/${rejected.id}`, { data: { type: 'reviewSubmissions', id: rejected.id, attributes: { submitted: true } } });
  console.log(dry ? 'Dry run done: nothing changed.' : `Resubmitted ${version} for review. It goes live by itself once Apple approves it.`);
  process.exit(0);
}
const open = (await api('GET', `/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=MAC_OS&filter[state]=READY_FOR_REVIEW`)).data[0];
const sub = open || (await write('start a review submission', 'POST', '/reviewSubmissions', {
  data: { type: 'reviewSubmissions', attributes: { platform: 'MAC_OS' }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } },
})).data;
const items = sub.id === '(dry run)' ? [] : (await api('GET', `/reviewSubmissions/${sub.id}/items`)).data;
if (!items.length || dry) await write(`add version ${version} to the review submission`, 'POST', '/reviewSubmissionItems', {
  data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } },
});
await write(`submit ${version} for review`, 'PATCH', `/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
console.log(dry ? 'Dry run done: nothing changed.' : `Submitted ${version} for review. It goes live by itself once Apple approves it.`);
