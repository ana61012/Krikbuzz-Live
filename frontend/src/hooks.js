import { useState, useRef, useEffect, useCallback } from "react";
import { reduceMatch, mergeGap } from "./match.mjs";
export const base = "/api/matches/demo";
export function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
export function save(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
async function request(path, body, token, signal) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: signal || AbortSignal.timeout(11000),
  }).catch(() => {
    throw Error("Connection interrupted. Try again.");
  });
  const result = await response.json();
  if (!response.ok) {
    const error = Error(
      typeof result.detail === "string"
        ? result.detail
        : "Please check your input and try again.",
    );
    error.status = response.status;
    throw error;
  }
  return result;
}
export function useSession() {
  const [auth, update] = useState(() => read("account"));
  const [picks, setPicks] = useState([]);
  const session = useRef(auth),
    serial = useRef(0);
  const setAuth = useCallback((value) => {
    session.current = value;
    serial.current++;
    update(value);
    setPicks([]);
    save("account", value);
  }, []);
  const api = useCallback(
    async (path, body) => {
      const token = session.current?.token;
      try {
        return await request(path, body, token);
      } catch (err) {
        if (
          err.status === 401 &&
          token &&
          token === session.current?.token &&
          path != "/api/auth/login"
        )
          setAuth(null);
        throw err;
      }
    },
    [setAuth],
  );
  const refresh = useCallback(async () => {
    if (!session.current) return;
    const id = ++serial.current;
    try {
      const r = await api(base + "/predictions");
      if (id === serial.current) setPicks(r.predictions);
    } catch {}
  }, [api]);
  useEffect(() => {
    if (auth) refresh();
  }, [auth, refresh]);
  return { auth, setAuth, api, picks, refresh };
}
export function useLiveMatch(refresh, onWicket) {
  const [data, setData] = useState(() => read("lastGame"));
  const [status, setStatus] = useState(() => (data ? "Offline" : "Connecting"));
  const [missed, setMissed] = useState(null);
  const latest = useRef(data);
  const apply = useCallback((event) => {
    const value = reduceMatch(latest.current, event);
    latest.current = value;
    setData(value);
  }, []);
  useEffect(() => {
    if (data) save("lastGame", { ...data, chat: [], leaderboard: [] });
  }, [data?.balls, data?.summary]);
  useEffect(() => {
    let stopped = false,
      ws,
      timer,
      requestAbort,
      attempt = 0,
      away,
      online = false;
    const key = "krikbuzz:away";
    try {
      away = Number(sessionStorage.getItem(key)) || null;
    } catch {}
    function leave() {
      away ??= latest.current?.seq;
      if (away)
        try {
          sessionStorage.setItem(key, String(away));
        } catch {}
    }
    function back() {
      if (!online || document.hidden || !latest.current) return;
      const from = away,
        to = latest.current.seq;
      if (from) setMissed((prev) => mergeGap(prev, from, to));
      away = null;
      try {
        sessionStorage.removeItem(key);
      } catch {}
    }
    function visibility() {
      if (document.hidden) leave();
      else back();
    }
    function reset() {
      attempt++;
      online = false;
      clearTimeout(timer);
      requestAbort?.abort();
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        ws.onopen = null;
        ws.close();
        ws = null;
      }
    }
    function retry() {
      reset();
      if (stopped) return;
      setStatus("Offline");
      timer = setTimeout(connect, 1200 + Math.random() * 400);
    }
    async function connect() {
      reset();
      const id = attempt;
      const old = latest.current?.seq;
      requestAbort = new AbortController();
      const deadline = setTimeout(() => {
        if (id === attempt) requestAbort.abort();
      }, 10000);
      try {
        const fresh = await request(base, null, null, requestAbort.signal);
        if (stopped || id !== attempt) return;
        if (!old || old > fresh.seq) apply({ type: "snapshot", value: fresh });
        let seq = old && old <= fresh.seq ? old : fresh.seq;
        const socket = (ws = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            seq,
        ));
        // Resume at the old cursor, then install the matching HTTP snapshot exactly once.
        function caughtUp() {
          if (id !== attempt || online || seq !== fresh.seq) return;
          apply({ type: "snapshot", value: fresh });
          online = true;
          setStatus("Live");
          refresh();
          if (document.hidden) away ??= old || seq;
          else {
            const from = old && old <= seq ? old : null,
              to = seq;
            if (from) setMissed((prev) => mergeGap(prev, from, to));
            back();
          }
        }
        socket.onopen = caughtUp;
        socket.onmessage = ({ data: frame }) => {
          if (stopped || id !== attempt) return;
          try {
            const event = JSON.parse(frame);
            if (event.type === "ball") {
              if (event.seq <= seq) return;
              if (event.seq !== seq + 1) return retry();
              seq = event.seq;
              if (!online) {
                caughtUp();
                return;
              }
              if (document.hidden) leave();
              apply(event);
              if (event.wicket) onWicket(event);
              if (event.overComplete || event.ended) refresh();
            } else if (online) apply(event);
          } catch {
            retry();
          }
        };
        socket.onclose = retry;
        socket.onerror = () => socket.close();
      } catch {
        if (!stopped && id === attempt) retry();
      } finally {
        clearTimeout(deadline);
      }
    }
    const wake = () => {
      if (!online) connect();
    };
    const handlers = {
      offline: retry,
      online: wake,
      pagehide: leave,
      pageshow: back,
    };
    for (const [name, fn] of Object.entries(handlers))
      window.addEventListener(name, fn);
    document.addEventListener("visibilitychange", visibility);
    connect();
    return () => {
      stopped = true;
      reset();
      for (const [name, fn] of Object.entries(handlers))
        window.removeEventListener(name, fn);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [refresh, onWicket, apply]);
  return { data, status, missed, setMissed, apply };
}

export function useNotifications(api, toast) {
  const [alerts, setAlerts] = useState(() => read("alerts"));
  const registration = useRef(null);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((r) => (registration.current = r))
        .catch(() => {});
  }, []);
  const onWicket = useCallback(
    async (e) => {
      if (read("alerts") !== "local") return;
      const body =
        e.bowler +
        " removes " +
        e.batter +
        " · " +
        e.team +
        " " +
        e.totalRuns +
        "/" +
        e.wickets;
      try {
        await registration.current.showNotification("Wicket!", {
          body,
          tag: "ball-" + e.seq,
          icon: "/192.png",
        });
      } catch {
        toast(body);
      }
    },
    [toast],
  );
  async function toggle(pushKey) {
    const reg = registration.current;
    let next = null;
    if (alerts) {
      try {
        await (await reg?.pushManager?.getSubscription())?.unsubscribe();
      } catch {}
      toast("Wicket alerts off");
    } else {
      if (!window.Notification || !reg)
        return toast(
          "Wicket alerts require HTTPS and browser notification support.",
        );
      if ((await Notification.requestPermission()) !== "granted")
        return toast("Notifications are blocked in this browser.");
      next = "local";
      if (pushKey && reg.pushManager) {
        try {
          const raw = pushKey.replace(/-/g, "+").replace(/_/g, "/");
          const applicationServerKey = Uint8Array.from(atob(raw), (c) =>
            c.charCodeAt(0),
          );
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          });
          await api(base + "/subscribe", sub.toJSON());
          next = "remote";
        } catch {}
      }
      toast(
        next === "remote"
          ? "Wicket push notifications enabled"
          : "Wicket alerts enabled while this page is open",
      );
    }
    setAlerts(next);
    save("alerts", next);
  }
  return { alerts, onWicket, toggle };
}
