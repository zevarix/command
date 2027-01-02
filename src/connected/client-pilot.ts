import { fields, type Command } from './wire';
import { icon } from '../ui';
import './pilot.css';

export function pilot(meta: HTMLMetaElement) {
  const url = meta.content;
  const key = meta.dataset['key'] ?? '';
  let token = '';
  let heartbeat = 0;
  const send = (path: string, payload: object, signal: AbortSignal) =>
    fetch(url + path, {
      signal,
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(payload),
    });
  function welcome(main: HTMLElement, ready: () => void) {
    main.innerHTML = `<section class="launch pilot">
      <div class="hero"><img src="../art/R05.jpg" alt="">
        <small>Command &nbsp; / &nbsp; Private pilot</small>
        <h1>${url ? 'Return to your seat' : 'Online rooms are closed'}</h1>
        <p>${url ? 'Sign in with your invitation account to play a private duel or resume a match.' : 'Only invited players can join during a scheduled playtest. Your offline game is always available.'}</p></div>
      ${
        url
          ? `<form class="picker" id="signin" autocomplete="off">
        <label for="email">Pilot email</label><input id="email" type="email" required autocomplete="off" autocapitalize="none">
        <label for="password">Password</label><input id="password" type="password" required autocomplete="off">
        <p>Only sign in on a trusted device. Refreshing signs you out here. Your decision clock keeps running.</p>
        <button class="primary">Sign in</button><p role="status"></p></form>`
          : `<div class="picker"><h2>${icon('shield')} Play together locally</h2>
        <p>Use Command Rooms on one computer. Open the game menu and choose Duel rooms for the local download.</p>
        <a class="primary" href="../">${icon('left')} Return to Command</a></div>`
      }
    </section>`;
    const form = main.querySelector('form');
    if (!form) return;
    form.addEventListener('submit', (e) => void signIn(e, form));
    async function signIn(e: SubmitEvent, form: HTMLFormElement) {
      e.preventDefault();
      const button = form.querySelector('button')!;
      if (button.disabled) return;
      button.disabled = true;
      const message = form.querySelector('p[role=status]')!;
      const email = form.querySelector<HTMLInputElement>('#email')!;
      const password = form.querySelector<HTMLInputElement>('#password')!;
      message.textContent = 'Signing in…';
      try {
        const response = send(
          '/auth/v1/token?grant_type=password',
          { email: email.value.trim(), password: password.value },
          AbortSignal.timeout(10000),
        );
        password.value = '';
        const result = await response;
        if (!result.ok) {
          message.textContent =
            result.status === 429 ? 'Try again later.' : 'Check your pilot account and password.';
          return;
        }
        const session: unknown = await result.json();
        if (
          !fields(session) ||
          typeof session['access_token'] !== 'string' ||
          !session['access_token']
        )
          throw Error();
        token = session['access_token'];
        email.value = '';
        main.innerHTML = '<p role="status">Checking seat…</p>';
        ready();
      } catch {
        message.textContent = 'Sign-in unavailable. Check your connection or play offline.';
      } finally {
        button.disabled = false;
      }
    }
  }
  return {
    welcome,
    authenticated: () => !!token,
    async signOut() {
      try {
        return (await send('/auth/v1/logout?scope=local', {}, AbortSignal.timeout(6000))).ok;
      } catch {
        return false;
      } finally {
        token = '';
      }
    },
    request(command: Command | undefined, stamp: string | undefined, signal: AbortSignal) {
      const check = stamp && Date.now() - heartbeat < 18000;
      if (!check) heartbeat = Date.now();
      return send(
        '/functions/v1/command',
        command ?? (check ? { type: 'read', since: stamp } : { type: 'read' }),
        signal,
      );
    },
  };
}
