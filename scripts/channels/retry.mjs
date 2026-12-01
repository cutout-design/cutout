// fetch with a few retries, for the store scripts (msstore.mjs, appstore.mjs). Microsoft's status endpoint
// once answered 500 while the submission went through, and the job showed as failed. So a server error
// (5xx), "too many requests" (429) or a network failure is tried again after a pause, up to 4 tries in all.
// Only for requests that are safe to repeat (reads, PUT/PATCH that set a value, a sign-in): a request that
// creates something (POST a new submission, version or review item) must pass retry: false, since a
// first try that went through but answered an error would otherwise create it twice.
export const PAUSES = [5000, 15000, 30000];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function fetchRetry(url, options, { retry = true, pauses = PAUSES, label = '' } = {}) {
  for (let i = 0; ; i++) {
    const last = !retry || i >= pauses.length;
    let r;
    try { r = await fetch(url, options); }
    catch (e) {
      if (last) throw e;
      console.log(`${label || options?.method || 'GET'}: ${e.cause?.code || e.message}; trying again in ${pauses[i] / 1000} s`);
      await sleep(pauses[i]); continue;
    }
    if (last || !(r.status >= 500 || r.status === 429)) return r;
    await r.text().catch(() => '');
    console.log(`${label || options?.method || 'GET'}: ${r.status}; trying again in ${pauses[i] / 1000} s`);
    await sleep(pauses[i]);
  }
}

// Which requests may repeat: everything but POST (POST creates in both store APIs).
export const safeToRepeat = method => method !== 'POST';
