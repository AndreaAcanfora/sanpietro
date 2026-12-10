/** Roadmap 13 (#139): report a bug from inside the game — screenshot, coordinates, game time, device.
 *  Reports go to the game server (POST /bug-report, stored there); scripts/fetch_bug_reports.mjs
 *  downloads them into a bug-reports/ folder so they can be analysed and fixed. If the server is
 *  unreachable (or not yet updated), the report downloads as a file instead, nothing is lost. */
export interface BugMeta { x: number; z: number; yaw: number; hours: number; name: string }

export function bugPanel(serverHttp: string | undefined, shot: () => string, meta: () => BugMeta, say: (m: string) => void) {
  const el = document.createElement('div');
  el.id = 'bug-panel'; el.hidden = true;
  el.innerHTML = `<h3>🐞 Segnala un problema</h3>
    <p>Scrivi cosa non va in questo punto: lo screenshot e le coordinate si allegano da soli.</p>
    <textarea id="bug-text" rows="4" maxlength="1000" placeholder="Es. qui la facciata è sbagliata, manca la panchina…"></textarea>
    <div class="row"><button id="bug-send">Invia segnalazione</button><button id="bug-close">Chiudi</button></div>`;
  document.body.appendChild(el);
  const text = el.querySelector<HTMLTextAreaElement>('#bug-text')!;
  el.querySelector('#bug-close')!.addEventListener('click', () => { el.hidden = true; });
  el.querySelector('#bug-send')!.addEventListener('click', async () => {
    const m = meta();
    const report = {
      text: text.value.trim(), x: +m.x.toFixed(1), z: +m.z.toFixed(1), yaw: +m.yaw.toFixed(2),
      hours: +m.hours.toFixed(2), name: m.name, ua: navigator.userAgent.slice(0, 200),
      screen: `${innerWidth}x${innerHeight}`, shot: shot(),
    };
    el.hidden = true; text.value = '';
    if (serverHttp) {
      try {
        const r = await fetch(`${serverHttp}/bug-report`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report),
        });
        if (r.ok) { say('🐞 Segnalazione inviata, grazie!'); return; }
      } catch { /* fall through to the download */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    a.download = `sanpietro-bug-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    say('🐞 Server non raggiungibile: segnalazione scaricata come file');
  });
  return { open() { el.hidden = false; text.focus(); } };
}
