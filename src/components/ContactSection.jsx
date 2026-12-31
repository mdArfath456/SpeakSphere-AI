import React from 'react';
import { ArrowUpRight, Mail, Phone } from 'lucide-react';
import { CONTACT_LINKS, CREATOR_INFO } from '../lib/contactInfo.js';

/**
 * Clean monochrome brand marks for LinkedIn and WhatsApp (zero extra dependencies).
 */
export function ContactIcon({ id, size = 20 }) {
  if (id === 'linkedin') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
      </svg>
    );
  }

  if (id === 'whatsapp') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        <path d="M9.6 8.8c.2-.3.5-.3.7-.3h.5c.2 0 .4.1.5.4l.7 1.6c.1.2.1.4-.1.6l-.4.5c-.1.1-.1.3 0 .5.3.5.8 1.1 1.4 1.5.5.4 1 .6 1.4.8.2.1.4 0 .5-.1l.6-.7c.2-.2.4-.2.6-.1l1.5.8c.2.1.3.3.3.5v.4c0 .4-.3.9-.8 1.1-.5.2-1.2.3-2.1 0-1.1-.3-2.3-1-3.5-2.1-1.1-1-1.9-2.2-2.2-3.2-.3-.9-.2-1.6.1-2.1.2-.2.4-.4.9-.5z" />
      </svg>
    );
  }

  if (id === 'email') {
    return <Mail size={size} strokeWidth={1.9} aria-hidden="true" />;
  }

  return <Phone size={size} strokeWidth={1.9} aria-hidden="true" />;
}

function getExternalProps(item) {
  return item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {};
}

export function ContactLinksList({ className = 'footer-links' }) {
  return (
    <div className={className}>
      {CONTACT_LINKS.map((item) => (
        <a
          key={item.id}
          href={item.href}
          aria-label={item.ariaLabel}
          className="footer-contact-link"
          {...getExternalProps(item)}
        >
          <ContactIcon id={item.id} size={16} />
          <span>{item.id === 'email' ? item.value : `${item.label}: ${item.value}`}</span>
        </a>
      ))}
    </div>
  );
}

/**
 * Reusable "Connect With Me" card section for LandingPage and SettingsPage.
 */
export function ContactSection({ variant = 'landing' }) {
  const isCompact = variant === 'compact';

  const content = (
    <>
      {isCompact ? (
        <div className="contact-compact-head">
          <h2 className="card-title">Contact &amp; Connect With Me</h2>
          <p className="page-subtitle">
            Questions, feedback, or collaboration ideas? Reach out directly to{' '}
            <strong>{CREATOR_INFO.name}</strong>.
          </p>
        </div>
      ) : (
        <div className="section-header contact-section-header">
          <p className="section-kicker">Connect With Me</p>
          <h2 className="section-title">Have a question or feedback? Reach out directly.</h2>
          <p className="section-lead">
            SpeakSphere AI is created by <strong>{CREATOR_INFO.name}</strong>. Connect via
            LinkedIn, Email, WhatsApp, or Phone anytime.
          </p>
        </div>
      )}

      <div className={`contact-cards-grid ${isCompact ? 'is-compact' : ''}`}>
        {CONTACT_LINKS.map((item) => (
          <a
            key={item.id}
            href={item.href}
            aria-label={item.ariaLabel}
            className={`contact-card contact-card-${item.id}`}
            {...getExternalProps(item)}
          >
            <div className="contact-card-top">
              <span className={`contact-icon-tile contact-icon-${item.id}`}>
                <ContactIcon id={item.id} size={20} />
              </span>
              <ArrowUpRight size={16} className="contact-card-arrow" aria-hidden="true" />
            </div>
            <div className="contact-card-body">
              <span className="contact-card-label">{item.label}</span>
              <span className="contact-card-value">{item.value}</span>
            </div>
          </a>
        ))}
      </div>
    </>
  );

  if (isCompact) {
    return (
      <section
        id="contact"
        className="surface-card contact-compact-card"
        aria-label={`Contact ${CREATOR_INFO.name}`}
      >
        {content}
      </section>
    );
  }

  return (
    <div className="landing-band" id="contact">
      <section className="landing-section" aria-label={`Contact ${CREATOR_INFO.name}`}>
        {content}
      </section>
    </div>
  );
}
