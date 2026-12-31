/**
 * Creator contact information and social media links for SpeakSphere AI.
 * Kept in a dedicated module so footer, landing page, and settings share one source of truth.
 */
export const CREATOR_INFO = Object.freeze({
  name: 'Mohammed Arfath Ahmed',
  role: 'Creator, SpeakSphere AI',
});

export const CONTACT_LINKS = Object.freeze([
  {
    id: 'linkedin',
    label: 'LinkedIn',
    value: 'in/arfathahmed',
    href: 'https://www.linkedin.com/in/arfathahmed',
    external: true,
    ariaLabel: 'Connect with Mohammed Arfath Ahmed on LinkedIn (opens in a new tab)',
  },
  {
    id: 'email',
    label: 'Email',
    value: 'mdarfathahmed4@gmail.com',
    href: 'mailto:mdarfathahmed4@gmail.com',
    external: false,
    ariaLabel: 'Send an email to Mohammed Arfath Ahmed at mdarfathahmed4@gmail.com',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    value: '+91 8374760456',
    href: 'https://wa.me/918374760456',
    external: true,
    ariaLabel: 'Chat with Mohammed Arfath Ahmed on WhatsApp (opens in a new tab)',
  },
  {
    id: 'phone',
    label: 'Phone',
    value: '+91 8374760456',
    href: 'tel:+918374760456',
    external: false,
    ariaLabel: 'Call Mohammed Arfath Ahmed at +91 8374760456',
  },
]);
