// Microsoft Store: submits the .appx packages that store.yml built, published automatically once Microsoft
// certifies them. Uses the Microsoft Store submission API. Run by .github/workflows/store.yml:
//   node scripts/channels/msstore.mjs <x.y.z> <packages.zip> [--dry-run]
// packages.zip holds the two .appx files at its top level. Environment: MSSTORE_TENANT_ID, MSSTORE_CLIENT_ID,
// MSSTORE_CLIENT_SECRET (an app registration in the Microsoft Entra tenant linked to Partner Center, added
// there with the Manager role). --dry-run only reads and prints what it would do.
// Steps: new submission (a copy of the last one: listing, screenshots, trailer, prices stay) → the old
// packages out, the new ones in → release notes from CHANGELOG.md (scripts/channels/notes.mjs) → publish
// as soon as certified → upload → commit → wait until Microsoft accepts it for certification.
import fs from 'node:fs';
import path from 'node:path';
import { storeNotes } from './notes.mjs';
import { fetchRetry, safeToRepeat } from './retry.mjs';

const STORE_ID = '9NXSW1KXR5HX'; // Cutout Image Editor in Partner Center
const API = `https://manage.devcenter.microsoft.com/v1.0/my/applications/${STORE_ID}`;
const [version, zip, flag] = process.argv.slice(2);
const dry = flag === '--dry-run';
if (!/^\d+\.\d+\.\d+$/.test(version || '') || !zip) { console.error('usage: node scripts/channels/msstore.mjs <x.y.z> <packages.zip> [--dry-run]'); process.exit(1); }
const { MSSTORE_TENANT_ID: TENANT, MSSTORE_CLIENT_ID: CLIENT, MSSTORE_CLIENT_SECRET: SECRET } = process.env;
if (!TENANT || !CLIENT || !SECRET) throw new Error('MSSTORE_TENANT_ID, MSSTORE_CLIENT_ID and MSSTORE_CLIENT_SECRET are needed');

const tok = await (await fetchRetry(`https://login.microsoftonline.com/${TENANT}/oauth2/token`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: CLIENT, client_secret: SECRET, resource: 'https://manage.devcenter.microsoft.com' }),
}, { label: 'Sign-in' /* a token request creates nothing: safe to repeat */ })).json();
if (!tok.access_token) throw new Error(`Sign-in to the Store API failed: ${tok.error_description || tok.error}`);
// Reads and PUTs are retried on server errors (retry.mjs); POSTs (new submission, commit) are not.
async function api(method, url, body) {
  const r = await fetchRetry(url, { method, headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) },
    { retry: safeToRepeat(method), label: `${method} ${url.replace(API, '') || '/'}` });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url.replace(API, '')}: ${r.status} ${text}`);
  return text ? JSON.parse(text) : {};
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const app = await api('GET', API);
console.log(`App: ${app.primaryName}; last published: ${app.lastPublishedApplicationSubmission?.id || 'none'}`);
const pending = app.pendingApplicationSubmission;
if (pending) {
  const s = await api('GET', `${API}/submissions/${pending.id}`);
  if (dry) { console.log(`[dry run] A submission is already open (${s.status}); a real run would stop here until it's done. Sign-in and access work.`); process.exit(0); }
  throw new Error(`A submission is already open (${s.status}${s.statusDetails?.errors?.length ? ': ' + JSON.stringify(s.statusDetails.errors) : ''}). Microsoft takes one at a time: wait for it to finish, or delete the draft in Partner Center, then rerun this job.`);
}

const notes = storeNotes(fs.readFileSync('CHANGELOG.md', 'utf8') /* the release tag's, from the working folder */, version, 'windows', 1500);
console.log(`Release notes:\n${notes}\n`);
const names = [`Cutout-${version}-x64.appx`, `Cutout-${version}-arm64.appx`];
if (dry) { console.log(`[dry run] would create a submission with ${names.join(' and ')}, publish as soon as certified, and commit it. Nothing changed.`); process.exit(0); }

const sub = await api('POST', `${API}/submissions`);
console.log(`New submission ${sub.id}`);
for (const p of sub.applicationPackages) p.fileStatus = 'PendingDelete';
for (const fileName of names) sub.applicationPackages.push({ fileName, fileStatus: 'PendingUpload', minimumDirectXVersion: 'None', minimumSystemRam: 'None' });
for (const l of Object.values(sub.listings || {})) l.baseListing.releaseNotes = notes;
sub.targetPublishMode = 'Immediate';
const { fileUploadUrl } = sub;
await api('PUT', `${API}/submissions/${sub.id}`, sub);

const bytes = fs.readFileSync(zip);
const up = await fetchRetry(fileUploadUrl.replace(/\+/g, '%2B'), { method: 'PUT', headers: { 'x-ms-blob-type': 'BlockBlob' }, body: bytes }, { label: 'Upload' }); // replaces the blob: safe to repeat
if (!up.ok) throw new Error(`Uploading ${path.basename(zip)} failed: ${up.status} ${await up.text()}`);
console.log(`Uploaded ${path.basename(zip)} (${(bytes.length / 1e6).toFixed(1)} MB)`);

await api('POST', `${API}/submissions/${sub.id}/commit`);
for (let i = 0; i < 120; i++) {
  const s = await api('GET', `${API}/submissions/${sub.id}/status`);
  if (s.status !== 'CommitStarted') {
    if (s.status === 'CommitFailed') throw new Error(`Microsoft refused the submission: ${JSON.stringify(s.statusDetails)}`);
    console.log(`Submitted ${version} (${s.status}). It's published by itself once certified.`);
    process.exit(0);
  }
  await sleep(30000);
}
throw new Error('The submission was still being committed after an hour; check Partner Center.');
