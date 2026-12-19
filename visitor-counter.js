import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

(() => {
  const SUPABASE_URL = "https://fmgtgqbkimnwahtlnbvc.supabase.co";
  const SUPABASE_KEY = "sb_publishable_GhjVXGYEN3HsaRvDAWeBdg_boKb8Y3H";
  const STORAGE_KEY = "punch-live-visitor-id";

  function getVisitorId() {
    try {
      let id = localStorage.getItem(STORAGE_KEY);
      if (!id) {
        id = typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : "visitor-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(STORAGE_KEY, id);
      }
      return id;
    } catch (_) {
      return "visitor-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
  }

  let liveBadge = null;
  let liveStyle = null;
  let repairObserver = null;

  function mountCounter() {
    const existing = document.getElementById("punch-live-visitors");
    if (existing) {
      liveBadge = existing;
      return existing;
    }

    const style = document.createElement("style");
    liveStyle = style;
    style.textContent = `
      #punch-live-visitors {
        position: fixed !important;
        left: max(16px, env(safe-area-inset-left)) !important;
        bottom: max(16px, env(safe-area-inset-bottom)) !important;
        right: auto !important;
        top: auto !important;
        z-index: 2147483647 !important;
        display: inline-flex !important;
        visibility: visible !important;
        opacity: 0;
        transform: translateY(9px) scale(.97);
        transition: opacity .28s ease, transform .28s cubic-bezier(.2,.8,.2,1);
        will-change: opacity, transform;
        align-items: center;
        gap: 9px;
        max-width: calc(100vw - 32px);
        padding: 9px 13px;
        border: 1px solid rgba(255,255,255,.16);
        border-radius: 999px;
        background: rgba(10, 12, 17, .68);
        color: #f4f5f6;
        box-shadow: 0 8px 28px rgba(0,0,0,.28), inset 0 1px 0 rgba(255,255,255,.09);
        backdrop-filter: blur(18px) saturate(150%);
        -webkit-backdrop-filter: blur(18px) saturate(150%);
        font: 500 12px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: .01em;
        pointer-events: none;
      }
      #punch-live-visitors.is-visible {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      html.directory-chrome-hidden #punch-live-visitors {
        opacity: 0 !important;
        transform: translateY(9px) scale(.97) !important;
      }
      #punch-live-visitors .punch-live-dot {
        position: relative;
        flex: 0 0 8px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #35d07f;
        box-shadow: 0 0 0 3px rgba(53,208,127,.12);
      }
      #punch-live-visitors .punch-live-dot::after {
        content: "";
        position: absolute;
        inset: -4px;
        border: 1px solid rgba(53,208,127,.55);
        border-radius: 50%;
        animation: punch-live-pulse 2s ease-out infinite;
      }
      #punch-live-visitors[data-state="offline"] .punch-live-dot {
        background: #9aa0a6;
        box-shadow: none;
      }
      #punch-live-visitors[data-state="offline"] .punch-live-dot::after { display: none; }
      #punch-live-visitors .punch-live-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      @keyframes punch-live-pulse {
        0% { transform: scale(.65); opacity: .8; }
        100% { transform: scale(1.65); opacity: 0; }
      }
      @media (max-width: 480px) {
        #punch-live-visitors {
          left: max(10px, env(safe-area-inset-left));
          bottom: max(10px, env(safe-area-inset-bottom));
          padding: 8px 11px;
          font-size: 11px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        #punch-live-visitors, #punch-live-visitors.is-visible { transition: none; }
        #punch-live-visitors .punch-live-dot::after { animation: none; }
      }
    `;
    document.head.appendChild(style);

    const badge = document.createElement("div");
    badge.id = "punch-live-visitors";
    badge.dataset.state = "connecting";
    badge.setAttribute("role", "status");
    badge.setAttribute("aria-live", "polite");
    badge.innerHTML = '<span class="punch-live-dot" aria-hidden="true"></span><span class="punch-live-label"></span>';
    document.body.appendChild(badge);
    liveBadge = badge;

    // Keep the counter mounted even if another page script rebuilds parts of the DOM.
    if (!repairObserver && document.documentElement && "MutationObserver" in window) {
      repairObserver = new MutationObserver(() => {
        if (!document.head.contains(liveStyle)) document.head.appendChild(liveStyle);
        if (liveBadge && !document.body.contains(liveBadge)) document.body.appendChild(liveBadge);
      });
      repairObserver.observe(document.documentElement, { childList: true, subtree: true });
    }

    return badge;
  }

  async function start() {
    const badge = mountCounter();
    if (!badge) return;
    const label = badge.querySelector(".punch-live-label");
    const client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      realtime: { params: { eventsPerSecond: 10 } }
    });
    const visitorId = getVisitorId();
    let hasCount = false;
    const channel = client.channel("punch-live-site-presence", {
      config: { presence: { key: visitorId } }
    });

    const updateCount = () => {
      const state = channel.presenceState();
      const count = Object.keys(state).length;
      badge.dataset.state = "online";
      hasCount = true;
      badge.classList.add("is-visible");
      label.textContent = count + (count === 1
        ? " person currently on the website"
        : " people currently on the website");
    };

    channel
      .on("presence", { event: "sync" }, updateCount)
      .on("presence", { event: "join" }, updateCount)
      .on("presence", { event: "leave" }, updateCount)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          try {
            await channel.track({ online_at: new Date().toISOString() });
            updateCount();
          } catch (_) {
            if (!hasCount) badge.classList.remove("is-visible");
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          if (!hasCount) badge.classList.remove("is-visible");
        }
      });

    window.addEventListener("pagehide", () => {
      try { channel.untrack(); } catch (_) {}
    }, { once: true });

    window.addEventListener("pageshow", () => {
      mountCounter();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
