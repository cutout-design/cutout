// Release notes for the stores ("What's new"), from a version's CHANGELOG.md section.
// Plain text: Markdown marks removed, "- " items become "• ". Per store:
//   - lines starting "Windows:" go only to the Microsoft Store, "Mac:" only to the Mac App Store (prefix removed);
//   - lines with <!-- download --> are left out of both stores (things only the direct download has, such as
//     the update check, Move to Applications or the installer). The comment doesn't show on GitHub.
import fs from 'node:fs';

// The lines under "## x.y.z (date)" up to the next "## ", plus that heading line
export function sectionWithHeading(changelog, version) {
  const lines = changelog.replace(/\r/g, '').split('\n');
  const start = lines.findIndex(l => l === `## ${version}` || l.startsWith(`## ${version} `));
  if (start < 0) throw new Error(`CHANGELOG.md has no ${version} section`);
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  return { heading: lines[start], body: lines.slice(start + 1, end).join('\n').trim() };
}
export const section = (changelog, version) => sectionWithHeading(changelog, version).body;

// Removes <!-- … --> comments (repeated until none is left, so nothing can rebuild one)
export function stripComments(s) {
  let prev;
  do { prev = s; s = s.replace(/ ?<!--[\s\S]*?(-->|$)/g, ''); } while (s !== prev);
  return s.replaceAll('<!--', '').replaceAll('-->', '');
}

const plain = s => s
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → their text
  .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

export function storeNotes(changelog, version, store /* 'mac' | 'windows' */, max) {
  const other = store === 'mac' ? 'Windows' : 'Mac', own = store === 'mac' ? 'Mac' : 'Windows';
  const lines = [];
  for (let line of section(changelog, version).split('\n')) {
    if (line.includes('<!-- download -->')) continue;
    line = stripComments(line).trimEnd();
    const item = line.match(/^- (.*)$/);
    let text = item ? item[1] : line;
    if (text.startsWith(other + ':')) continue;
    if (text.startsWith(own + ':')) text = text.slice(own.length + 1).trim().replace(/^./, c => c.toUpperCase());
    lines.push(item ? '• ' + plain(text) : plain(text));
  }
  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!out.replace(/[•\s]/g, '')) out = 'Fixes and small improvements.';
  if (max && out.length > max) out = out.slice(0, out.lastIndexOf('\n', max - 40)) + '\n• More in the full release notes on GitHub.';
  return out;
}

// The section as Markdown for one platform's download (winget, Homebrew): the other platform's lines left out,
// the own "Windows:" / "Mac:" prefix removed, <!-- download --> lines kept (that download has the update check etc.).
export function platformNotes(body, platform /* 'mac' | 'windows' */) {
  const other = platform === 'mac' ? 'Windows' : 'Mac', own = platform === 'mac' ? 'Mac' : 'Windows';
  return stripComments(body).split('\n').flatMap(line => {
    const m = line.match(/^(\s*- )(.*)$/), text = m ? m[2] : line;
    if (text.startsWith(other + ':')) return [];
    if (!text.startsWith(own + ':')) return [line];
    return [(m ? m[1] : '') + text.slice(own.length + 1).trim().replace(/^./, c => c.toUpperCase())];
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// node scripts/channels/notes.mjs 2.0.2 mac|windows  → prints the notes (to check them before a release)
if (process.argv[1]?.endsWith('notes.mjs')) {
  const [version, store] = process.argv.slice(2);
  if (version && store) console.log(storeNotes(fs.readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'), version, store));
}
