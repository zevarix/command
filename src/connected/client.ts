import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import { esc, icon } from '../ui';
import { orderTips } from '../defense';
import { Duel } from './client-table';
import { fields, roomState, type Command, type ReportReason, type RoomState } from './wire';
import './client.css';
import { pilot } from './client-pilot';

const meta = document.querySelector<HTMLMetaElement>('meta[name="command-pilot"]');
const online = meta ? pilot(meta) : undefined;
const offline = online ? '../' : '/offline/';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `<header><strong>
  <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="16" fill="none" stroke="currentColor"/>
  <path fill="currentColor" d="M22 0l4 17 18 5-18 4-4 18-5-18L0 22l17-5z"/><path fill="#3c8ab6" d="M22 22V0l4 17 18 5zm0 0v22l-5-18L0 22z"/></svg>
  COMMAND</strong><small>${online ? 'Private pilot' : 'Local host'} <span>· Unranked</span></small>
  <a href="${offline}">${icon('left')} Play offline</a>
  <button data-do="logout" hidden>Sign out</button></header>
  <div id="notice" role="alert" hidden></div>
  <main><p role="status">Contacting match host…</p></main>
  <dialog aria-labelledby="question"></dialog>`;
const main = app.querySelector('main')!;
const dialog = app.querySelector('dialog')!;
const notice = app.querySelector<HTMLElement>('#notice')!;
const hideTip = orderTips();
const duel = new Duel();
let state: RoomState | undefined;
let selectedPack = '';
let active: AbortController | undefined;
let sending = false;
let reconnecting = false;
let retryTimer: number | undefined;
let failures = 0;

function clearSeat() {
  dialog.close();
  dialog.replaceChildren();
  state = undefined;
  hideTip();
  main.replaceChildren();
  duel.mount(main, { phase: 'lobby', packs: [], stamp: '' });
  delete main.dataset['phase'];
}

function say(message = '', action?: 'retry' | 'reload') {
  notice.hidden = !message;
  notice.innerHTML =
    esc(message) +
    (action
      ? ` <button data-do="${action}">${action === 'retry' ? 'Reconnect' : 'Reload'}</button> · <a href="${offline}">Play offline</a>`
      : '');
}

function packName(s: RoomState) {
  const entry = s.packs.find((p) => p.id === s.pack);
  return entry ? esc(entry.title + ' v' + entry.version + ' · ' + entry.map) : '';
}

function lobby(s: RoomState) {
  const items = s.packs.map(
    (p) => `<option value="${esc(p.id)}" ${selectedPack === p.id ? 'selected' : ''}>
    ${esc(p.title)} v${esc(p.version)} · ${esc(p.map)}</option>`,
  );
  return `<section class="launch">
    <div class="hero"><img src="${offline}art/R05.jpg" alt="">
      <small>Command network &nbsp; / &nbsp; 1v1</small>
      <h1>Choose your duel</h1>
      <p>${online ? 'Play with another invited tester.' : 'Play from two browser profiles on this computer.'} Each profile has its own private hand.</p>
    </div>
    <div class="picker"><label for="pack">Content pack</label>
      <select id="pack" name="pack">${items.join('')}</select>
      <p>Both players must choose the same pack. Custom packs and rules stay offline.</p></div>
    <div class="modes"><section><h2>${icon('shield')} Private room</h2>
      <button class="primary" data-do="create">${icon('zoom')} Create room</button>
      <form id="invitation" autocomplete="off"><label for="code">Or enter an invite code</label>
       <input id="code" name="invite" required spellcheck="false" maxlength="32" placeholder="12 characters">
       <button data-do="join">Join room</button></form></section>
    <section><h2>${icon('aim')} Community</h2><p>Match with another waiting player on this host. Each decision has a five-minute limit.</p>
      <button data-do="queue">${icon('play')} Find match</button></section></div>
    ${s.reason ? `<p role="status">${esc(s.reason)}</p>` : ''}
  </section>`;
}

function waiting(s: RoomState) {
  return `<section class="launch waiting"><small>${packName(s)}</small>
    <h1>${s.mode === 'invite' ? 'Private room ready' : 'Finding a match'}</h1>
    ${
      s.invite
        ? `<p>${online ? 'Share this code privately with another tester.' : 'Open this host in a second browser profile.'} Select the same pack and enter this code.</p>
      <div class="ticket"><output id="invite" aria-label="Invite code">${esc(s.invite)}</output>
      <button data-do="copy">Copy code</button></div>`
        : '<p>Waiting for someone on this host to choose the same pack. Your duel starts automatically.</p>'
    }
    <p role="status" class="timer">Waiting for opponent · <time></time> left</p>
    <button data-do="cancel">${icon('close')} Cancel</button></section>`;
}

function controls(s: RoomState) {
  return `<footer><small>${s.mode === 'invite' ? 'Private' : 'Community'} · ${packName(s)}</small>
    ${
      s.reported
        ? '<span role="status">Report saved on this host</span>'
        : '<button data-do="report">Report</button>'
    }
    <button data-do="leave">${s.phase === 'finished' ? 'Return to lobby' : 'Leave match'}</button></footer>`;
}

function clock() {
  if (!state?.expires) return;
  const timer = main.querySelector('time');
  if (!timer) return;
  const seconds = Math.max(0, Math.ceil((state.expires - Date.now()) / 1000));
  timer.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  timer.classList.toggle('urgent', seconds <= 30);
}

function draw() {
  if (!state) return;
  hideTip();
  main.dataset['phase'] = state.phase;
  main.innerHTML =
    state.phase === 'lobby'
      ? lobby(state)
      : state.phase === 'waiting'
        ? waiting(state)
        : duel.render(state) + controls(state);
  duel.mount(main, state);
  clock();
}

function apply(next: RoomState) {
  if (state?.room !== next.room || state?.phase !== next.phase) dialog.close();
  const changed =
    next.stamp !== state?.stamp || state?.room !== next.room || state?.phase !== next.phase;
  const decision = next.view?.revision !== state?.view?.revision || next.phase !== state?.phase;
  state = next;
  if (changed) draw();
  if (decision && next.view && scrollY > 80) {
    main.querySelector('.phase')?.scrollIntoView({ block: 'nearest' });
  }
}

// No credentials or hands in URLs, JS storage or recordings. Cancel any long
// read before a command, then accept a response only for the current request.
async function request(command?: Command, watch = false) {
  if (sending || (online && (!online.authenticated() || (watch && document.hidden)))) return;
  clearTimeout(retryTimer);
  active?.abort();
  active = new AbortController();
  const current = active;
  const timer = window.setTimeout(() => current.abort(), watch ? 25000 : 10000);
  const since = watch && state ? '?since=' + encodeURIComponent(state.stamp) : '';
  if (command) {
    sending = true;
    main.setAttribute('aria-busy', 'true');
    say();
  }
  let poll = false;
  try {
    const response = online
      ? await online.request(command, watch ? state?.stamp : undefined, current.signal)
      : await fetch('/room' + since, {
          signal: current.signal,
          cache: 'no-store',
          ...(command
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(command),
              }
            : {}),
        });
    const result: unknown = response.status === 204 ? undefined : await response.json();
    if (current !== active) return;
    if (!response.ok) {
      const message =
        fields(result) && typeof result['error'] === 'string' && result['error']
          ? result['error']
          : undefined;
      if (online && (response.status === 401 || response.status === 403)) {
        clearSeat();
        main.inert = true;
        say('Pilot access expired or unavailable. Sign in again to check your seat.', 'reload');
        return;
      }
      if (online && (response.status === 429 || response.status === 503)) {
        dialog.close();
        if (state?.phase !== 'lobby' || !command) main.inert = true;
        say(message ?? 'Pilot unavailable.', 'retry');
        return;
      }
      if (response.status === 401) {
        main.inert = true;
        say('Your room session has expired.', 'reload');
        return;
      }
      if (response.status === 503 && !command) throw Error('Unavailable');
      say(message ?? 'Room unavailable.');
      // Another tab or a timeout may have changed the seat while we were acting.
      if (command && (response.status === 409 || state?.room)) {
        retryTimer = window.setTimeout(() => void request(), 150);
      } else if (!command) throw Error('Unavailable');
      return;
    }
    if (reconnecting || main.inert || !watch) {
      reconnecting = false;
      main.inert = false;
      say();
    }
    failures = 0;
    if (response.status !== 204) {
      if (!roomState(result)) throw Error('Invalid room response');
      apply(result);
    }
    poll = !!state?.room && state.phase !== 'lobby';
  } catch {
    if (current !== active) return;
    reconnecting = true;
    main.inert = true;
    dialog.close();
    say('Connection interrupted. Checking the latest position…', 'retry');
    // Re-read before enabling input. Never resend an ambiguous order.
    const delay = Math.min(15000, 3000 * 2 ** Math.min(failures++, 3) + Math.random() * 800);
    if (!online || failures < 3) retryTimer = window.setTimeout(() => void request(), delay);
  } finally {
    clearTimeout(timer);
    if (current === active) {
      sending = false;
      main.removeAttribute('aria-busy');
      if (poll && online && state?.phase === 'finished') {
        // One read at result expiry instead of polling an idle scoreboard.
        // If this machine's clock runs ahead of the server, back off.
        const untilLobby = (state.expires ?? Date.now()) - Date.now();
        retryTimer = window.setTimeout(
          () => void request(undefined, true),
          untilLobby > 0 ? Math.min(301000, untilLobby + 250) : 15000,
        );
      } else if (poll) {
        const waitingForMe =
          state?.phase === 'playing' && state.view?.decision === state.view?.self;
        retryTimer = window.setTimeout(
          () => void request(undefined, true),
          online ? (waitingForMe ? 8000 : 2300) : 60,
        );
      }
    }
  }
}

function confirm(kind: 'report' | 'leave') {
  dialog.innerHTML =
    kind === 'leave'
      ? `<h2 id="question">Leave this match?</h2><p>This ends the duel for both players.</p>
      <button data-do="dismiss">Stay</button> <button data-do="confirm-leave">Leave match</button>`
      : `<h2 id="question">Report a problem</h2><p>Save one report for this match with the ${online ? 'pilot operator' : 'local host'}.</p>
      <div class="reasons"><button data-report="conduct">Conduct</button>
      <button data-report="stalling">Stalling</button>
      <button data-report="bug">Game bug</button></div><button data-do="dismiss">Cancel</button>`;
  dialog.showModal();
}

main.addEventListener('change', (e) => {
  if (e.target instanceof HTMLSelectElement) selectedPack = e.target.value;
});
const chosen = () => main.querySelector('select')!.value;
main.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state?.phase !== 'lobby' || sending) return;
  const invite = main.querySelector('input')!.value.trim().replace(/[\s-]/g, '');
  if (!/^[\da-f]{12}$/i.test(invite)) return say('Enter the 12 characters from the private room.');
  void request({ type: 'join', pack: chosen(), invite: invite.toUpperCase() });
});
app.addEventListener('click', (e) => void onClick(e));
async function onClick(e: MouseEvent) {
  const button = (e.target as Element).closest('button');
  if (!button) return;
  if (button.dataset['do'] === 'logout' && online) {
    button.disabled = true;
    clearTimeout(retryTimer);
    active?.abort();
    active = undefined;
    clearSeat();
    say('Signing out…');
    const revoked = await online.signOut();
    if (revoked) location.reload();
    else {
      button.hidden = true;
      say(
        'This tab has dropped your credentials. Server sign-out was not confirmed. Close this tab on shared devices.',
        'reload',
      );
    }
    return;
  }
  if (sending) return;
  const { do: action, report } = button.dataset;
  if (action === 'reload') return location.reload();
  if (action === 'retry') return request();
  if (!state) return;
  if (action === 'create' || action === 'queue') return request({ type: action, pack: chosen() });
  if (!state.room) return;
  const room = state.room;
  if (action === 'copy' && state.invite) {
    try {
      await navigator.clipboard.writeText(state.invite);
      button.textContent = 'Copied';
    } catch {
      say('Select and copy the invite code manually.');
    }
    return;
  }
  if (action === 'cancel') return request({ type: 'cancel', room });
  if (action === 'report' || (action === 'leave' && state.phase === 'playing'))
    return confirm(action);
  if (action === 'dismiss') return dialog.close();
  if (action === 'leave' || action === 'confirm-leave') {
    dialog.close();
    return request({ type: 'leave', room });
  }
  if (report) {
    dialog.close();
    return request({ type: 'report', room, reason: report as ReportReason });
  }
  if (state.view) {
    const command = duel.click(state, button, draw);
    if (command) return request(command);
  }
}
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  if (online) location.reload();
  else void request();
});
window.setInterval(clock, 1000);
if (online) {
  online.welcome(main, () => {
    app.querySelector<HTMLButtonElement>('[data-do=logout]')!.hidden = false;
    void request();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && online.authenticated() && state?.room && !main.inert) void request();
  });
} else void request();
