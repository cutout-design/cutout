// Release notes for the stores ("What's new"), from a version's CHANGELOG.md section.
// Plain text: Markdown marks removed, "- " items become "• ". Per store:
//   - lines starting "Windows:" go only to the Microsoft Store, "Mac:" only to the Mac App Store (prefix removed);
//   - lines with <!-- download --> are left out of both stores (things only the direct download has, such as
//     the update check, Move to Applications or the installer). The comment doesn't show on GitHub.
import fs from 'node:fs';

export function section(changelog, version) {
  const esc = version.replace(/\./g, '\\.');
  const m = changelog.replace(/\r/g, '').match(new RegExp(`^## ${esc}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  if (!m) throw new Error(`CHANGELOG.md has no ${version} section`);
  return m[1].trim();
}

const plain = s => s
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → their text
  .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

export function storeNotes(changelog, version, store /* 'mac' | 'windows' */, max) {
  const other = store === 'mac' ? 'Windows' : 'Mac', own = store === 'mac' ? 'Mac' : 'Windows';
  const lines = [];
  for (let line of section(changelog, version).split('\n')) {
    if (line.includes('<!-- download -->')) continue;
    line = line.replace(/<!--[\s\S]*?-->/g, '').trimEnd();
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

// node scripts/channels/notes.mjs 2.0.2 mac|windows  → prints the notes (to check them before a release)
if (process.argv[1]?.endsWith('notes.mjs')) {
  const [version, store] = process.argv.slice(2);
  if (version && store) console.log(storeNotes(fs.readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'), version, store));
}
