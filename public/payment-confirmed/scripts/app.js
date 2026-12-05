import { fetchPaymentStatus } from "./payment-status.js?v=20261124-8";

const title = document.querySelector("#confirmation-title");
const message = document.querySelector("#confirmation-message");
const mark = document.querySelector("#confirmation-mark");
const eyebrow = document.querySelector("#confirmation-eyebrow");
const homeLink = document.querySelector("#home-link");
const receiptPrompt = document.querySelector("#receipt-prompt");
const receiptCard = document.querySelector("#receipt-card");
const receiptReveal = document.querySelector("#receipt-reveal");
const snapchatLink = document.querySelector("#snapchat-link");

const receiptItem = document.querySelector("#receipt-item");
const receiptPriorityRow = document.querySelector("#receipt-priority-row");
const receiptPriority = document.querySelector("#receipt-priority");
const receiptPremadeRow = document.querySelector("#receipt-premade-row");
const receiptPremade = document.querySelector("#receipt-premade");
const receiptAmount = document.querySelector("#receipt-amount");
const receiptRef = document.querySelector("#receipt-ref");
const receiptTime = document.querySelector("#receipt-time");
const receiptAuth = document.querySelector("#receipt-auth");

const reservationId = new URLSearchParams(window.location.search).get("reservation_id");
const paymentRequestToken = new URLSearchParams(window.location.search).get("payment_request");
const maximumChecks = 45;
let checks = 0;
let confirmedCustomPayment;

function computeSecurityToken(id, timestamp) {
  const cleanId = (id || "").replace(/-/g, "").toUpperCase();
  const seed = (timestamp ? new Date(timestamp).getTime() : Date.now()).toString(16).toUpperCase();
  const partA = cleanId.slice(0, 4);
  const partB = cleanId.slice(4, 8);
  const partC = seed.slice(-4).padStart(4, "X");
  return `ROXY-AUTH-${partA}-${partB}-${partC}`;
}

function formatCurrency(cents, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "USD").toUpperCase(),
  }).format((cents || 0) / 100);
}

function formatDate(timestamp) {
  const date = timestamp ? new Date(timestamp) : new Date();
  return date.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function showFinal(heading, detail, isSuccess = false) {
  title.textContent = heading;
  message.textContent = detail;
  if (receiptPrompt) receiptPrompt.hidden = true;
  if (receiptCard) receiptCard.hidden = true;
  if (snapchatLink) snapchatLink.hidden = true;
  if (homeLink) homeLink.hidden = false;
  if (mark) {
    if (isSuccess) {
      mark.textContent = "✓";
      mark.style.background = "";
    } else {
      mark.textContent = "×";
      mark.style.background = "#8b1d3f";
    }
  }
}

const RECEIPT_LABELS = {
  house_1mo: "Join Roxanne’s House (1 Month)",
  promo_3mo: "Holidays Promo (3 Months)",
  promo_5mo: "Holidays Promo (5 Months)",
  premade: "Pre-made Content",
  custom: "Custom Content Request",
};

function renderReceipt(payment) {
  if (!receiptCard) return;

  const formattedTime = formatDate(payment.paidAt);
  const formattedAmount = formatCurrency(payment.amountCents, payment.currency);

  if (receiptItem) {
    receiptItem.textContent = payment.description || RECEIPT_LABELS[payment.paymentType] || "Custom Content Request";
  }

  if (receiptPriorityRow) {
    receiptPriorityRow.hidden = !payment.priority;
    if (receiptPriority) {
      receiptPriority.textContent = payment.priority ? "Included (Top Priority)" : "Standard";
    }
  }

  if (receiptPremadeRow) {
    receiptPremadeRow.hidden = !payment.premadeAccess;
    if (receiptPremade) {
      receiptPremade.textContent = payment.premadeAccess ? "Included (Instant Access)" : "Standard";
    }
  }

  if (receiptAmount) receiptAmount.textContent = formattedAmount;
  if (receiptRef) receiptRef.textContent = payment.id || payment.token || "—";
  if (receiptTime) receiptTime.textContent = formattedTime;
  if (receiptAuth) receiptAuth.textContent = computeSecurityToken(payment.id || payment.token || "", payment.paidAt);

  receiptCard.hidden = false;
}

if (receiptReveal) {
  receiptReveal.addEventListener("click", () => {
    if (!confirmedCustomPayment) return;

    // Trigger file download for reservations
    if (!confirmedCustomPayment.isPrivateRequest) {
      const downloadAnchor = document.createElement("a");
      downloadAnchor.href = `/api/premade-access-receipt?reservation_id=${encodeURIComponent(confirmedCustomPayment.id)}`;
      downloadAnchor.download = `roxy-receipt-${confirmedCustomPayment.id.slice(0, 8)}.html`;
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    }

    // Render receipt view in-place for screenshotting
    renderReceipt(confirmedCustomPayment);
    if (receiptPrompt) receiptPrompt.hidden = true;
    if (eyebrow) eyebrow.textContent = "ROXY / OFFICIAL RECEIPT";
    if (title) title.textContent = "Your Receipt";
    if (message) message.textContent = "Screenshot this receipt and send it to me on Snapchat @annesoroxy so we can get started.";
    if (snapchatLink) snapchatLink.hidden = false;
    if (homeLink) homeLink.hidden = false;

    receiptCard.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

async function checkPaymentStatus() {
  if (!reservationId) {
    showFinal("Payment reference missing.", "Return home and begin checkout again.", false);
    return;
  }

  try {
    const payment = await fetchPaymentStatus(reservationId);

    if (payment.status === "paid") {
      if (mark) {
        mark.textContent = "✓";
        mark.style.background = "";
      }

      if (payment.paymentType === "tip") {
        showFinal("Thank you for the love.", "I got your tip. Thank you for spoiling me, it means the world to me.", true);
        if (receiptCard) receiptCard.hidden = true;
        if (receiptPrompt) receiptPrompt.hidden = true;
        if (snapchatLink) snapchatLink.hidden = true;
        if (homeLink) homeLink.hidden = false;
        return;
      }

      title.textContent = "You’re in.";
      message.textContent = "Your spot is locked in. Grab your receipt below to connect on Snapchat.";
      confirmedCustomPayment = payment;
      if (receiptPrompt) receiptPrompt.hidden = false;
      if (receiptCard) receiptCard.hidden = true;
      if (snapchatLink) snapchatLink.hidden = true;
      if (homeLink) homeLink.hidden = true;
      return;
    }

    if (payment.status === "failed") {
      showFinal("Payment didn’t go through.", "Your card wasn't charged, so you can try again whenever you're ready.", false);
      return;
    }

    checks += 1;
    if (checks >= maximumChecks) {
      showFinal("Payment is still pending.", "We haven’t confirmed payment yet. Please keep this page open or refresh shortly—do not resend payment unless instructed.", false);
      return;
    }

    window.setTimeout(checkPaymentStatus, 2000);
  } catch (error) {
    checks += 1;
    if (checks >= maximumChecks || error.message === "Payment reference not found.") {
      showFinal("Confirmation is temporarily unavailable.", "Please check back shortly.", false);
      return;
    }
    window.setTimeout(checkPaymentStatus, 2000);
  }
}

async function checkPrivateRequestStatus() {
  try {
    const response = await fetch(`/api/payment-request/${encodeURIComponent(paymentRequestToken)}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    if (payload.request.status === "paid") {
      if (mark) {
        mark.textContent = "✓";
        mark.style.background = "";
      }
      title.textContent = "You’re in.";
      message.textContent = "Your spot is locked in. Grab your receipt below to connect on Snapchat.";
      confirmedCustomPayment = {
        id: payload.request.id || paymentRequestToken.slice(0, 16).toUpperCase(),
        token: paymentRequestToken,
        description: payload.request.description || "Private Content Request",
        amountCents: payload.request.amountCents,
        currency: payload.request.currency,
        paidAt: payload.request.paidAt || Date.now(),
        priority: false,
        premadeAccess: false,
        isPrivateRequest: true,
      };
      if (receiptPrompt) receiptPrompt.hidden = false;
      if (receiptCard) receiptCard.hidden = true;
      if (snapchatLink) snapchatLink.hidden = true;
      if (homeLink) homeLink.hidden = true;
      return;
    }
    if (payload.request.status === "failed" || payload.request.status === "expired") {
      showFinal("Payment didn’t go through.", "Your card wasn’t charged. Hit me up on Snapchat if you need a fresh link.", false);
      return;
    }
    checks += 1;
    if (checks >= maximumChecks) return showFinal("Payment is still pending.", "We haven’t confirmed payment yet. Please keep this page open or refresh shortly—do not resend payment unless instructed.", false);
    window.setTimeout(checkPrivateRequestStatus, 2000);
  } catch {
    showFinal("Confirmation is temporarily unavailable.", "Please check back shortly.", false);
  }
}

if (paymentRequestToken) checkPrivateRequestStatus();
else checkPaymentStatus();
