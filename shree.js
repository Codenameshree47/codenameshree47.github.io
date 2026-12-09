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
  if (get('ol.accent') === 'blue') d.setAttribute('data-accent', 'blue');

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

  async function api(action, data, timeoutMs, override){
    var c = override || cfg();
    if (!c.url) throw new Error('NOCONFIG');
    var ctl = (timeoutMs && window.AbortController) ? new AbortController() : null;
    var timer = ctl ? setTimeout(function(){ ctl.abort(); }, timeoutMs) : null;
    var res;
    try { res = await fetch(c.url, { method: 'POST', body: JSON.stringify(Object.assign({ action: action, token: c.pin }, data || {})), signal: ctl ? ctl.signal : undefined }); }
    catch (e) { if (e && e.name === 'AbortError') throw new Error('TIMEOUT'); throw e; }
    finally { if (timer) clearTimeout(timer); }
    var j; try { j = await res.json(); } catch (e) { throw new Error('Backend did not reply with data — check the URL ends with /exec'); }
    if (!j.ok){
      if (/wrong pin/i.test(j.error || '') && !override){ lock(); }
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
    if (a === 'blue') d.setAttribute('data-accent', 'blue'); else d.removeAttribute('data-accent');
    set('ol.accent', a);
    document.dispatchEvent(new Event('shree:theme'));
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', function(){ document.dispatchEvent(new Event('shree:theme')); });

  window.Shree = { home: HOME, markOpen: markOpen, cfg: cfg, saveCfg: saveCfg, isLocked: isLocked, api: api, lock: lock,
    isDark: isDark, setTheme: setTheme, setAccent: setAccent, get: get, set: set };
})();
