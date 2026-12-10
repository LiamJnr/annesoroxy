export const SPINNER_SVG = `<svg class="spinner" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 32 32" aria-hidden="true"><path d="M0 0h32v32H0z" fill="none" /><path fill="currentColor" d="M16 3a3 3 0 1 0 .002 6.002A3 3 0 0 0 16 3M8.937 6.438a2.5 2.5 0 0 0-2.5 2.5c0 1.378 1.122 2.5 2.5 2.5a2.5 2.5 0 0 0 0-5m14.126 1.5c-.551 0-1 .449-1 1s.449 1 1 1s1-.45 1-1c0-.551-.45-1-1-1M6 13.75a2.25 2.25 0 1 0 .001 4.501A2.25 2.25 0 0 0 6 13.75m20 1a1.25 1.25 0 1 0-.002 2.498A1.25 1.25 0 0 0 26 14.75M8.937 21.063c-1.105 0-2 .894-2 2a1.999 1.999 0 1 0 4 0c0-1.106-.894-2-2-2m14.126.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3M16 24.25c-.965 0-1.75.785-1.75 1.75s.785 1.75 1.75 1.75s1.75-.785 1.75-1.75s-.785-1.75-1.75-1.75" /></svg>`;

export function createCheckoutUi() {
  const modal = document.querySelector("#checkout-modal");
  const backdrop = document.querySelector("#checkout-backdrop");
  const title = document.querySelector("#checkout-title");
  const priceEl = document.querySelector("#checkout-price");
  const regularPriceEl = document.querySelector("#checkout-regular-price");
  const currentPriceEl = document.querySelector("#checkout-current-price");
  const closeButton = document.querySelector(".checkout-panel__close");
  const slot = document.querySelector(".checkout-slot");
  const snapchatForm = document.querySelector("#snapchat-step");
  const snapchatInput = document.querySelector("#snapchat-handle");
  const snapchatHint = document.querySelector("#snapchat-hint");
  const snapchatChecks = Array.from(document.querySelectorAll("[data-snapchat-confirm]"));
  const snapchatContinue = document.querySelector("#snapchat-continue");
  const turnstileSlot = document.querySelector("#turnstile-slot");
  const form = document.querySelector("#checkout-form");
  const paymentElementTarget = document.querySelector("#payment-element");
  const submitButton = form?.querySelector(".checkout-submit");

  let statusEl = null;
  let currentSubmitLabel = "Lock In My Spot";
  let turnstileLoader;
  let turnstileWidgetId;
  let turnstileToken = "";

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileLoader) return turnstileLoader;

    turnstileLoader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error("Security check could not load."));
      script.onerror = () => reject(new Error("Security check could not load."));
      document.head.append(script);
    });

    return turnstileLoader;
  }

  async function renderTurnstile() {
    if (!turnstileSlot || turnstileWidgetId !== undefined) return;

    try {
      const configResponse = await fetch("/api/checkout-config", { cache: "no-store" });
      const config = await configResponse.json().catch(() => null);
      if (!configResponse.ok || !config?.turnstileSiteKey) {
        throw new Error(config?.error || "Checkout protection is not configured yet.");
      }

      const turnstile = await loadTurnstile();
      turnstileWidgetId = turnstile.render(turnstileSlot, {
        sitekey: config.turnstileSiteKey,
        action: "payment_intent",
        theme: "light",
        size: "flexible",
        callback(token) { turnstileToken = token; },
        "expired-callback"() {
          turnstileToken = "";
          turnstile.reset(turnstileWidgetId);
        },
        "error-callback"() { turnstileToken = ""; },
      });
    } catch (error) {
      setSnapchatError(error.message || "Security check could not load. Please try again.");
    }
  }

  function resetTurnstile() {
    turnstileToken = "";
    if (turnstileWidgetId !== undefined && window.turnstile) window.turnstile.reset(turnstileWidgetId);
  }

  function removeTurnstile() {
    turnstileToken = "";
    if (turnstileWidgetId !== undefined && window.turnstile) window.turnstile.remove(turnstileWidgetId);
    turnstileWidgetId = undefined;
    turnstileSlot?.replaceChildren();
  }

  function getOrCreateStatus() {
    if (!statusEl && slot) {
      statusEl = document.createElement("p");
      statusEl.className = "checkout-status";
      statusEl.setAttribute("role", "status");
      statusEl.setAttribute("aria-live", "polite");
      slot.prepend(statusEl);
    }
    return statusEl;
  }

  function removeStatus() {
    if (statusEl) {
      statusEl.remove();
      statusEl = null;
    }
  }

  function setSnapchatError(message = "") {
    if (snapchatHint) snapchatHint.textContent = message;
    if (message) snapchatInput?.focus();
  }

  function areChecksAccepted() {
    return snapchatChecks.length === 0 || snapchatChecks.every((box) => box.checked);
  }

  function syncContinueState() {
    if (!snapchatContinue) return;
    snapchatContinue.disabled = !areChecksAccepted();
  }

  snapchatChecks.forEach((box) => {
    box.addEventListener("change", syncContinueState);
  });

  return {
    backdrop,
    closeButton,
    snapchatForm,
    form,
    paymentElementTarget,
    setPanelTitle(value, regularAmountCents) {
      const [heading, detail] = String(value || "").split(" — ");
      title.textContent = heading || "—";
      if (regularPriceEl) {
        if (regularAmountCents) {
          regularPriceEl.textContent = `$${(regularAmountCents / 100).toFixed(2)}`;
          regularPriceEl.hidden = false;
        } else {
          regularPriceEl.textContent = "";
          regularPriceEl.hidden = true;
        }
      }
      if (currentPriceEl) {
        currentPriceEl.textContent = detail || "";
      }
      if (priceEl) {
        priceEl.hidden = !detail;
      }
    },
    openPanel() {
      modal?.classList.add("is-open");
      modal?.setAttribute("aria-hidden", "false");
      document.body.style.overflow = "hidden";
    },
    closePanel() {
      removeStatus();
      removeTurnstile();
      modal?.classList.remove("is-open");
      modal?.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
    },
    showSnapchatStep() {
      removeStatus();
      if (snapchatHint) snapchatHint.textContent = "";
      snapchatChecks.forEach((box) => { box.checked = false; });
      if (snapchatContinue) {
        snapchatContinue.textContent = "Continue to Payment";
      }
      syncContinueState();
      if (snapchatForm) snapchatForm.hidden = false;
      if (form) form.hidden = true;
      renderTurnstile();
      window.setTimeout(() => snapchatInput?.focus(), 40);
    },
    hideSnapchatStep() {
      if (snapchatForm) snapchatForm.hidden = true;
    },
    getSnapchatHandle() {
      return (snapchatInput?.value || "").trim().replace(/^@+/, "");
    },
    areChecksAccepted,
    getTurnstileToken() { return turnstileToken; },
    resetTurnstile,
    setSnapchatError,
    setSnapchatLoading(isLoading) {
      if (!snapchatContinue) return;
      if (isLoading) {
        snapchatContinue.disabled = true;
        snapchatContinue.innerHTML = `<span class="button-spinner-wrap">${SPINNER_SVG}</span><span>Getting things ready…</span>`;
      } else {
        snapchatContinue.textContent = "Continue to Payment";
        syncContinueState();
      }
    },
    setStatus(message, isError = false) {
      if (!message) {
        removeStatus();
        return;
      }
      const el = getOrCreateStatus();
      el.textContent = message;
      el.classList.toggle("is-error", isError);
    },
    setLoading(message = "Getting things ready for you…") {
      const el = getOrCreateStatus();
      el.innerHTML = `<span class="checkout-spinner-wrap">${SPINNER_SVG}</span><span>${message}</span>`;
      el.classList.remove("is-error");
    },
    showForm() {
      removeStatus();
      if (form) form.hidden = false;
    },
    hideForm() {
      if (form) form.hidden = true;
    },
    setSubmitLabel(text) {
      currentSubmitLabel = text;
      if (submitButton) submitButton.textContent = text;
    },
    setSubmitting(isSubmitting) {
      if (!submitButton) return;
      submitButton.disabled = isSubmitting;
      if (isSubmitting) {
        submitButton.innerHTML = `<span class="button-spinner-wrap">${SPINNER_SVG}</span><span>Securing your spot…</span>`;
      } else {
        submitButton.textContent = currentSubmitLabel;
      }
    },
  };
}
