/* Shree Apps — shared by every page: lock check, theme, backend calls.
   Load it first in <head>:  <script src="../shree.js"></script>
   Settings live in this browser only: ol.cfg (url, pin, name…), ol.theme, ol.accent, shree.until (auto-lock time). */
(function () {
  var d = document.documentElement;
  var HOME = new URL('.', document.currentScript.src).pathname;   // folder of this file = the Home page
  function get(k){ try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v){ try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }

  // theme + colour before the page paints
  var t = get('ol.theme'); if (t === 'light' || t === 'dark') d.setAttribute('data-theme', t);
  var ac = get('ol.accent'); if (ac === 'blue' || ac === 'glass') d.setAttribute('data-accent', 'blue'); if (ac === 'glass') d.setAttribute('data-skin', 'glass');

  function cfg(){ try { return JSON.parse(get('ol.cfg') || '{}') || {}; } catch (e) { return {}; } }
  function saveCfg(c){ set('ol.cfg', JSON.stringify(c)); }
  // "Every time I open": unlocked only for this app session (cleared when the app/tab is closed),
  // and locks again after 30 s in the background.
  var GRACE = 30000;
  function ss(k, v){ try { if (v === undefined) return sessionStorage.getItem(k); v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function onOpen(){ return get('shree.lockDays') === 'open'; }
  function wipePin(){ var c = cfg(); if (c.pin){ c.pin = ''; saveCfg(c); } }
  if (onOpen() && !ss('shree.s')) wipePin();          // fresh launch → PIN needed
  function markOpen(){ ss('shree.s', '1'); }
  function isLocked(){
    var c = cfg(), until = Number(get('shree.until') || 0);
    return !c.url || !c.pin || (until > 0 && Date.now() > until);
  }
  document.addEventListener('visibilitychange', function(){
    if (!onOpen()) return;
    if (document.hidden){ ss('shree.hid', String(Date.now())); return; }
    var t = Number(ss('shree.hid') || 0); ss('shree.hid', null);
    if (t && Date.now() - t > GRACE && cfg().pin){
      wipePin(); ss('shree.s', null);
      if (d.hasAttribute('data-hub')) location.replace(HOME); else lock();
    }
  });
  // app pages: go to the lock screen first if locked
  if (!d.hasAttribute('data-hub') && isLocked()) {
    location.replace(HOME + '?next=' + encodeURIComponent(location.pathname + location.search));
  }

  /* ---- fast PIN check + Face ID (all stored in this browser only) ----
     shree.ph   = salted SHA-256 of the last PIN the server accepted → instant unlock without waiting for Google
     shree.fid  = Face ID passkey id;  shree.kp = PIN kept for Face ID unlocks (only while Face ID is on) */
  function b64u(buf){ var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
  function unb64u(t){ t = t.replace(/-/g,'+').replace(/_/g,'/'); while (t.length % 4) t += '='; var s = atob(t), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  function rnd(n){ return crypto.getRandomValues(new Uint8Array(n)); }
  async function hashPin(pin){
    var salt = get('shree.salt'); if (!salt){ salt = b64u(rnd(16)); set('shree.salt', salt); }
    return b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + pin)));
  }
  async function rememberPin(pin){ try { set('shree.ph', await hashPin(pin)); if (get('shree.fid')) set('shree.kp', pin); } catch (e) {} }
  async function pinMatches(pin){ var ph = get('shree.ph'); if (!ph) return false; try { return (await hashPin(pin)) === ph; } catch (e) { return false; } }
  function forgetPin(){ set('shree.ph', null); set('shree.kp', null); }
  async function faceAvailable(){ try { return !!(window.PublicKeyCredential && navigator.credentials && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; } }
  function faceOn(){ return !!(get('shree.fid') && get('shree.kp')); }
  function faceOff(){ set('shree.fid', null); set('shree.kp', null); }
  async function faceEnable(pin){
    var cred = await navigator.credentials.create({ publicKey: {
      challenge: rnd(32), rp: { name: 'Shree', id: location.hostname },
      user: { id: rnd(16), name: 'Shree', displayName: (cfg().name || 'Shree') + ' · Shree apps' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000, attestation: 'none' } });
    set('shree.fid', b64u(cred.rawId)); set('shree.kp', pin);
  }
  async function faceUnlock(){
    var a = await navigator.credentials.get({ publicKey: {
      challenge: rnd(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: unb64u(get('shree.fid')) }] } });
    if (!a) throw new Error('Cancelled');
    var c = cfg(); c.pin = get('shree.kp'); saveCfg(c);
  }

  async function api(action, data, timeoutMs, override){
    var c = override || cfg();
    if (!c.url) throw new Error('NOCONFIG');
    var ctl = (timeoutMs && window.AbortController) ? new AbortController() : null;
    var timer = ctl ? setTimeout(function(){ ctl.abort(); }, timeoutMs) : null;
    var res;
    var body = JSON.stringify(Object.assign({ action: action, token: c.pin }, data || {}));
    try {
      for (var attempt = 0; ; attempt++){   // one retry: iPhones sometimes drop Google's redirected reply
        try { res = await fetch(c.url, { method: 'POST', body: body, signal: ctl ? ctl.signal : undefined }); break; }
        catch (e1){ if (attempt >= 1 || (e1 && e1.name === 'AbortError') || !navigator.onLine) throw e1; await new Promise(function(r){ setTimeout(r, 700); }); }
      }
    }
    catch (e) { if (e && e.name === 'AbortError') throw new Error('TIMEOUT'); throw e; }
    finally { if (timer) clearTimeout(timer); }
    var j; try { j = await res.json(); } catch (e) { throw new Error('Backend did not reply with data — check the URL ends with /exec'); }
    if (!j.ok){
      if (/wrong pin/i.test(j.error || '') && !override){ forgetPin(); lock(); }   // PIN changed elsewhere
      throw new Error(j.error || 'Server error');
    }
    return j;
  }
  function lock(){
    var c = cfg(); c.pin = ''; saveCfg(c);
    location.replace(HOME + '?next=' + encodeURIComponent(location.pathname));
  }
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function isDark(){ var a = d.getAttribute('data-theme'); return a ? a === 'dark' : !!(mq && mq.matches); }
  function setTheme(v){
    if (v === 'system'){ d.removeAttribute('data-theme'); set('ol.theme', null); }
    else { d.setAttribute('data-theme', v); set('ol.theme', v); }
    document.dispatchEvent(new Event('shree:theme'));
  }
  function setAccent(a){
    if (a === 'blue' || a === 'glass') d.setAttribute('data-accent', 'blue'); else d.removeAttribute('data-accent');
    if (a === 'glass') d.setAttribute('data-skin', 'glass'); else d.removeAttribute('data-skin');
    set('ol.accent', a);
    document.dispatchEvent(new Event('shree:theme'));
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', function(){ document.dispatchEvent(new Event('shree:theme')); });

  window.Shree = { home: HOME, markOpen: markOpen, rememberPin: rememberPin, pinMatches: pinMatches,
    faceAvailable: faceAvailable, faceOn: faceOn, faceOff: faceOff, faceEnable: faceEnable, faceUnlock: faceUnlock, cfg: cfg, saveCfg: saveCfg, isLocked: isLocked, api: api, lock: lock,
    isDark: isDark, setTheme: setTheme, setAccent: setAccent, get: get, set: set };
})();
