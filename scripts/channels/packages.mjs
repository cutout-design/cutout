// Writes the winget manifests and the Homebrew cask for a published release.
//   node scripts/channels/packages.mjs 2.0.3 <out folder>
// → <out>/winget/CutoutDesign.Cutout*.yaml (the files of manifests/c/CutoutDesign/Cutout/<version>/ in
//   microsoft/winget-pkgs) and <out>/homebrew/cutout.rb (Casks/cutout.rb in cutout-design/homebrew-tap).
// Everything comes from the public GitHub release: hashes from SHA256SUMS.txt (checked against GitHub's own
// digests) and the release notes from that version's CHANGELOG.md section at the tag. Publishes nothing;
// .github/workflows/channels.yml does that. Set GITHUB_TOKEN to avoid the API's rate limit.
import fs from 'node:fs';
import path from 'node:path';

const [version, out] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || '') || !out) { console.error('usage: node scripts/channels/packages.mjs <x.y.z> <out folder>'); process.exit(1); }
const REPO = 'cutout-design/cutout', ID = 'CutoutDesign.Cutout';
const PRODUCT_CODE = 'afdc2b4e-58bd-593a-81cc-71270c105b44'; // from the app ID app.cutout; the same in every version
const headers = { 'User-Agent': 'Cutout', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
const get = async (url, json = true) => {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return json ? r.json() : r.text();
};

const rel = await get(`https://api.github.com/repos/${REPO}/releases/tags/v${version}`);
const asset = name => rel.assets.find(a => a.name === name);
const sumsAsset = asset('SHA256SUMS.txt');
if (!sumsAsset) throw new Error(`v${version} has no SHA256SUMS.txt`);
const sums = {};
for (const line of (await get(sumsAsset.browser_download_url, false)).split('\n')) {
  const m = line.match(/^([0-9a-f]{64})\s+\*?(\S+)/);
  if (m) sums[m[2]] = m[1];
}
const sha = name => {
  const a = asset(name);
  if (!a) throw new Error(`v${version} has no ${name}`);
  if (!sums[name]) throw new Error(`SHA256SUMS.txt has no ${name}`);
  if (a.digest && a.digest !== `sha256:${sums[name]}`) throw new Error(`${name}: SHA256SUMS.txt and GitHub's digest differ`);
  return sums[name];
};
const files = { x64: `Cutout-${version}.exe`, arm64: `Cutout-${version}-arm64.exe`, mac: `Cutout-${version}.dmg` };

// Release notes: the "## x.y.z (date)" section of CHANGELOG.md at the tag
const log = await get(`https://raw.githubusercontent.com/${REPO}/v${version}/CHANGELOG.md`, false);
const esc = version.replace(/\./g, '\\.');
const m = log.replace(/\r/g, '').match(new RegExp(`^## ${esc}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
if (!m) throw new Error(`CHANGELOG.md at v${version} has no ${version} section`);
const date = (m[0].match(/^## \S+ \((\d{4}-\d\d-\d\d)\)/) || [])[1] || rel.published_at.slice(0, 10);
const notes = m[1].replace(/ ?<!--[\s\S]*?-->/g, '').trim().split('\n').map(l => '  ' + l.trimEnd()).join('\n'); // no store markers (scripts/channels/notes.mjs)

const base = `https://github.com/${REPO}/releases/download/v${version}`;
const save = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text.trim() + '\n'); };

save(path.join(out, 'winget', `${ID}.yaml`), `
# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.1.28.0.schema.json

PackageIdentifier: ${ID}
PackageVersion: ${version}
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.28.0
`);

save(path.join(out, 'winget', `${ID}.locale.en-US.yaml`), `
# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.1.28.0.schema.json

PackageIdentifier: ${ID}
PackageVersion: ${version}
PackageLocale: en-US
Publisher: Cutout
PublisherUrl: https://cutout.design
PublisherSupportUrl: https://github.com/${REPO}/issues
PrivacyUrl: https://cutout.design/privacy/
PackageName: Cutout
PackageUrl: https://cutout.design
License: MIT
LicenseUrl: https://github.com/${REPO}/blob/main/LICENSE
ShortDescription: A lightweight raster scratchpad for designers
Description: |-
  Cutout handles the quick bitmap fixes that come up while designing in Figma: cut out a background,
  pull part of an image onto its own layer, fill, erase, scale, line things up, then copy the result
  back to Figma or save it as PNG or JPEG. Paste, fix, copy back.
Moniker: cutout
Tags:
- design
- figma
- image-editor
- magic-wand
- png
- raster
- remove-background
- screenshot
ReleaseNotes: |-
${notes}
ReleaseNotesUrl: https://github.com/${REPO}/releases/tag/v${version}
Documentations:
- DocumentLabel: User guide
  DocumentUrl: https://cutout.design/guide/
ManifestType: defaultLocale
ManifestVersion: 1.28.0
`);

save(path.join(out, 'winget', `${ID}.installer.yaml`), `
# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.28.0.schema.json

PackageIdentifier: ${ID}
PackageVersion: ${version}
InstallerType: nullsoft
Scope: user
InstallModes:
- silent
UpgradeBehavior: install
FileExtensions:
- gif
- jpeg
- jpg
- png
- svg
- webp
ProductCode: ${PRODUCT_CODE}
ReleaseDate: ${date}
AppsAndFeaturesEntries:
- DisplayName: Cutout ${version}
  Publisher: Cutout
  ProductCode: ${PRODUCT_CODE}
InstallationMetadata:
  DefaultInstallLocation: '%LocalAppData%\\Programs\\cutout'
Installers:
- Architecture: x64
  InstallerUrl: ${base}/${files.x64}
  InstallerSha256: ${sha(files.x64).toUpperCase()}
- Architecture: arm64
  InstallerUrl: ${base}/${files.arm64}
  InstallerSha256: ${sha(files.arm64).toUpperCase()}
ManifestType: installer
ManifestVersion: 1.28.0
`);

// The release is signed and notarized and updates itself, so no Open Anyway note and auto_updates true.
save(path.join(out, 'homebrew', 'cutout.rb'), `
cask "cutout" do
  version "${version}"
  sha256 "${sha(files.mac)}"

  url "https://github.com/${REPO}/releases/download/v#{version}/Cutout-#{version}.dmg"
  name "Cutout"
  desc "Lightweight raster scratchpad for designers"
  homepage "https://cutout.design/"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :ventura

  app "Cutout.app"

  zap trash: [
    "~/Library/Application Support/com.apple.sharedfilelist/com.apple.LSSharedFileList.ApplicationRecentDocuments/app.cutout.sfl*",
    "~/Library/Application Support/Cutout",
    "~/Library/Caches/app.cutout",
    "~/Library/Caches/app.cutout.ShipIt",
    "~/Library/HTTPStorages/app.cutout",
    "~/Library/Logs/Cutout",
    "~/Library/Preferences/app.cutout.plist",
    "~/Library/Saved Application State/app.cutout.savedState",
  ]
end
`);

console.log(`Wrote the winget manifests and the cask for ${version} to ${out}`);
