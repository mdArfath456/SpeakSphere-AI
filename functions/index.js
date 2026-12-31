/**
 * Firebase Cloud Functions v2 template for deploying SpeakSphere AI Gemini endpoints
 * directly to Firebase Functions alongside Cloud Firestore & Storage.
 *
 * Configure GEMINI_API_KEY via:
 *   firebase functions:secrets:set GEMINI_API_KEY
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { GoogleGenAI } = require('@google/genai');

const geminiApiKey = defineSecret('GEMINI_API_KEY');

exports.englishTutor = onCall({ secrets: [geminiApiKey] }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in to use the AI English Tutor.');
  }
  const message = typeof request.data?.message === 'string' ? request.data.message.trim().slice(0, 1500) : '';
  const language = typeof request.data?.language === 'string' ? request.data.language.trim().slice(0, 32) : 'English';
  const level = typeof request.data?.level === 'string' ? request.data.level.trim().slice(0, 32) : 'Intermediate';
  if (!message) {
    throw new HttpsError('invalid-argument', 'Message is required.');
  }

  const ai = new GoogleGenAI({ apiKey: geminiApiKey.value() });
  const interaction = await ai.interactions.create({
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    system_instruction: `You are SpeakSphere AI, an encouraging English tutor. Level: ${level}. Explain grammar and corrections in ${language}. Return JSON with reply, nativeExplanation, correction, mistakeCategory, vocabularyTip, nextPrompt.`,
    input: message,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
    },
  });

  return JSON.parse(interaction.output_text || '{}');
});
