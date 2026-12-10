import { createPaymentIntent } from "./payment-api.js?v=20261124-3";
import { createStripeClient, loadStripe } from "./stripe-loader.js?v=20261124-3";

const SNAPCHAT_HANDLE_PATTERN = /^[a-zA-Z0-9._-]{3,15}$/;

export function createCheckoutController({ ui, appearance }) {
  let pendingSelection;
  let activeCheckout;
  let mountedPaymentElement;
  let attempt = 0;
  let isPreparing = false;
  let isSubmitting = false;

  function clearMountedCheckout() {
    mountedPaymentElement?.unmount();
    mountedPaymentElement = undefined;
    activeCheckout = undefined;
    ui.hideForm();
    ui.paymentElementTarget.replaceChildren();
  }

  function select(paymentType, label, options = {}) {
    if (isPreparing) return;

    attempt += 1;
    const { triggerButton: _triggerButton, regularAmountCents, ...apiOptions } = options;
    pendingSelection = { paymentType, label, apiOptions };

    clearMountedCheckout();
    ui.setPanelTitle(label, regularAmountCents);
    ui.setSubmitLabel(paymentType === "tip" ? "Send Love" : "Lock In My Spot");
    ui.openPanel();
    ui.showSnapchatStep();
  }

  async function submitSnapchat() {
    if (!pendingSelection || isPreparing) return;

    if (!ui.areChecksAccepted()) {
      ui.setSnapchatError("Please check both boxes above to continue.");
      return;
    }

    const handle = ui.getSnapchatHandle();
    if (!SNAPCHAT_HANDLE_PATTERN.test(handle)) {
      ui.setSnapchatError("Enter a valid Snapchat username (3–15 letters, numbers, ., _, or -).");
      return;
    }

    ui.setSnapchatError("");
    const currentAttempt = ++attempt;
    isPreparing = true;
    ui.setSnapchatLoading(true);

    try {
      const { paymentType, apiOptions } = pendingSelection;
      const checkout = await createPaymentIntent(paymentType, {
        ...apiOptions,
        snapchatHandle: handle,
        turnstileToken: ui.getTurnstileToken(),
      });
      const Stripe = await loadStripe();
      if (currentAttempt !== attempt) return;

      const stripe = createStripeClient(Stripe, checkout.publishableKey, checkout.stripeAccount);
      const elements = stripe.elements({ clientSecret: checkout.clientSecret, appearance });
      const paymentElement = elements.create("payment");

      ui.hideSnapchatStep();
      ui.showForm();
      paymentElement.mount(ui.paymentElementTarget);

      if (currentAttempt !== attempt) {
        paymentElement.unmount();
        return;
      }

      mountedPaymentElement = paymentElement;
      activeCheckout = { stripe, elements, reservationId: checkout.reservationId };
      ui.setStatus("");
    } catch (error) {
      if (currentAttempt !== attempt) return;
      ui.resetTurnstile();
      ui.setSnapchatError(error.message || "Checkout could not be prepared. Please try again.");
    } finally {
      ui.setSnapchatLoading(false);
      if (currentAttempt === attempt) isPreparing = false;
    }
  }

  function close() {
    attempt += 1;
    isPreparing = false;
    isSubmitting = false;
    pendingSelection = undefined;
    clearMountedCheckout();
    ui.closePanel();
  }

  async function submit() {
    if (!activeCheckout || isSubmitting) return;

    isSubmitting = true;
    ui.setSubmitting(true);
    ui.setStatus("");

    try {
      const validation = await activeCheckout.elements.submit();
      if (validation.error) {
        ui.setStatus(validation.error.message || "Aww double-check your card details and try again.", true);
        return;
      }

      const confirmationUrl = new URL("/payment-confirmed/", window.location.origin);
      confirmationUrl.searchParams.set("reservation_id", activeCheckout.reservationId);

      const result = await activeCheckout.stripe.confirmPayment({
        elements: activeCheckout.elements,
        confirmParams: { return_url: confirmationUrl.toString() },
        redirect: "if_required",
      });

      if (result.error) {
        ui.setStatus(result.error.message || "Payment could not be submitted.", true);
        return;
      }

      window.location.assign(confirmationUrl.toString());
    } catch {
      ui.setStatus("Payment could not be submitted. Please try again.", true);
    } finally {
      isSubmitting = false;
      ui.setSubmitting(false);
    }
  }

  return { close, select, submit, submitSnapchat };
}
