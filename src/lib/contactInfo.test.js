import test from 'node:test';
import assert from 'node:assert/strict';
import { CREATOR_INFO, CONTACT_LINKS } from './contactInfo.js';

test('CREATOR_INFO contains the exact requested creator name', () => {
  assert.equal(CREATOR_INFO.name, 'Mohammed Arfath Ahmed');
});

test('CONTACT_LINKS includes LinkedIn in place of Instagram alongside Email, WhatsApp, and Phone', () => {
  assert.equal(CONTACT_LINKS.length, 4);

  const byId = Object.fromEntries(CONTACT_LINKS.map((item) => [item.id, item]));

  assert.equal(byId.instagram, undefined);
  assert.equal(byId.linkedin.href, 'https://www.linkedin.com/in/arfathahmed');
  assert.equal(byId.linkedin.external, true);

  assert.equal(byId.email.href, 'mailto:mdarfathahmed4@gmail.com');
  assert.equal(byId.email.value, 'mdarfathahmed4@gmail.com');
  assert.equal(byId.email.external, false);

  assert.equal(byId.whatsapp.href, 'https://wa.me/918374760456');
  assert.equal(byId.whatsapp.external, true);

  assert.equal(byId.phone.href, 'tel:+918374760456');
  assert.equal(byId.phone.value, '+91 8374760456');
  assert.equal(byId.phone.external, false);
});

test('every contact link provides a non-empty accessible ariaLabel', () => {
  for (const item of CONTACT_LINKS) {
    assert.ok(item.label.length > 0);
    assert.ok(item.value.length > 0);
    assert.ok(item.ariaLabel.length > 10);
  }
});
