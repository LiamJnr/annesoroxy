export const paymentOffers = {
  house_1mo: { label: "Join Roxanne’s House", amountCents: 999, regularAmountCents: 2000, duration: "1 Month" },
  promo_3mo: { label: "Holidays Promo", amountCents: 1999, regularAmountCents: 6000, duration: "3 Months" },
  promo_5mo: { label: "Holidays Promo", amountCents: 3999, regularAmountCents: 10000, duration: "5 Months" },
};

export const paymentOptions = {
  house_1mo: `${paymentOffers.house_1mo.label} — $${(paymentOffers.house_1mo.amountCents / 100).toFixed(2)} (${paymentOffers.house_1mo.duration})`,
  promo_3mo: `${paymentOffers.promo_3mo.label} — $${(paymentOffers.promo_3mo.amountCents / 100).toFixed(2)} (${paymentOffers.promo_3mo.duration})`,
  promo_5mo: `${paymentOffers.promo_5mo.label} — $${(paymentOffers.promo_5mo.amountCents / 100).toFixed(2)} (${paymentOffers.promo_5mo.duration})`,
  custom: "Custom Content Request",
  tip: "Spoil Me (Tip)",
};

export const stripeAppearance = {
  theme: "flat",
  variables: {
    colorPrimary: "#6b35d9",
    colorBackground: "#f7f7f7",
    colorText: "#111111",
    borderRadius: "10px",
    fontFamily: "Poppins, sans-serif",
  },
};
