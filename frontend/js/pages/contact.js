import { renderNavbar, renderFooter, createIcon, setFieldError, clearFormErrors } from "../core/ui.js";

const CONTACT_EMAIL = "motorledger@gmail.com";
const CONTACT_TOPICS = new Set([
  "Account help",
  "Access request",
  "Vehicle record correction",
  "Partnership",
  "Other",
]);

export function validateContactForm({ name = "", email = "", topic = "", message = "" } = {}) {
  const errors = {};
  const cleanName = String(name).trim();
  const cleanEmail = String(email).trim();
  const cleanTopic = String(topic).trim();
  const cleanMessage = String(message).trim();

  if (!cleanName) errors.name = "Enter your name.";
  if (!cleanEmail) errors.email = "Enter your email address.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) errors.email = "Enter a valid email address.";
  if (!CONTACT_TOPICS.has(cleanTopic)) errors.topic = "Choose a topic.";
  if (!cleanMessage) errors.message = "Enter a message.";

  return { errors, values: { name: cleanName, email: cleanEmail, topic: cleanTopic, message: cleanMessage } };
}

export function buildContactMailto({ name, email, topic, message }) {
  const subject = encodeURIComponent(`[Motor-Ledger] ${String(topic).trim()}`);
  const body = encodeURIComponent(`Name: ${String(name).trim()}\nEmail: ${String(email).trim()}\n\nMessage:\n${String(message).trim()}`);
  return `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
}

export function initContactPage({
  renderNavbarFn = renderNavbar,
  renderFooterFn = renderFooter,
  navigate = (url) => { window.location.href = url; },
  documentRef = document,
} = {}) {
  renderNavbarFn(null, { layout: "top" });
  renderFooterFn();

  for (const [id, iconName] of [
    ["contact-phone-icon", "phone"],
    ["contact-mail-icon", "mail"],
    ["contact-map-icon", "map-pin"],
  ]) {
    const mount = documentRef.getElementById(id);
    if (mount) {
      mount.textContent = "";
      mount.appendChild(createIcon(iconName, "contact-card-svg"));
    }
  }

  const form = documentRef.getElementById("contact-form");
  if (!form) return;

  const controls = {
    name: form.querySelector('[name="name"]'),
    email: form.querySelector('[name="email"]'),
    topic: form.querySelector('[name="topic"]'),
    message: form.querySelector('[name="message"]'),
  };

  for (const control of Object.values(controls)) {
    control?.addEventListener("input", () => setFieldError(control, ""));
    control?.addEventListener("change", () => setFieldError(control, ""));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearFormErrors(form);
    const { errors, values } = validateContactForm({
      name: controls.name?.value,
      email: controls.email?.value,
      topic: controls.topic?.value,
      message: controls.message?.value,
    });

    for (const [field, message] of Object.entries(errors)) {
      setFieldError(controls[field], message);
    }

    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid) {
      controls[firstInvalid]?.focus();
      return;
    }

    navigate(buildContactMailto(values));
  });
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) initContactPage();
