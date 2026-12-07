import type { DataMessage, ReplyQuote } from '../models/data-message';
import { MAX_NAME_LENGTH } from './display-name.util';

export const MAX_CHAT_LENGTH = 1000;
/** How much of the answered message a reply carries. */
export const MAX_QUOTE_LENGTH = 200;
/** Most message ids in one receipt (keeps it well under the frame size cap). */
export const MAX_RECEIPT_IDS = 50;

/**
 * Turns raw data-channel input into a typed message, or `null`.
 *
 * ⚠️ Whatever arrives over the data channel comes from ANOTHER browser, so it
 * is untrusted: it could be modified, malformed or huge. We check every field
 * instead of trusting `JSON.parse(...) as DataMessage`. (Angular's `{{ }}`
 * escapes HTML when rendering, so the text can't inject markup either.)
 */
export function parseDataMessage(raw: unknown): DataMessage | null {
  // Text frames only; also cap the size before parsing anything.
  if (typeof raw !== 'string' || raw.length > MAX_CHAT_LENGTH * 8) return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;

  if (value['type'] === 'chat') {
    const { id, from, text, sentAt } = value;
    if (!isString(id, 1, 100) || !isString(from, 1, MAX_NAME_LENGTH) || !isString(text, 1, MAX_CHAT_LENGTH)) return null;
    if (typeof sentAt !== 'number' || !Number.isFinite(sentAt)) return null;
    // A broken quote only loses the quote, not the message.
    const replyTo = parseQuote(value['replyTo']);
    return replyTo ? { type: 'chat', id, from, text, sentAt, replyTo } : { type: 'chat', id, from, text, sentAt };
  }

  if (value['type'] === 'state') {
    const { mic, cam, screen, recording = false } = value;
    if (typeof mic !== 'boolean' || typeof cam !== 'boolean' || typeof screen !== 'boolean') return null;
    // Missing = an older version of the app, which can't record: false.
    if (typeof recording !== 'boolean') return null;
    return { type: 'state', mic, cam, screen, recording };
  }

  if (value['type'] === 'typing') {
    if (typeof value['typing'] !== 'boolean') return null;
    return { type: 'typing', typing: value['typing'] };
  }

  if (value['type'] === 'receipt') {
    const { status, ids } = value;
    if (status !== 'delivered' && status !== 'read') return null;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_RECEIPT_IDS) return null;
    if (!ids.every((id) => isString(id, 1, 100))) return null;
    return { type: 'receipt', status, ids: [...ids] };
  }

  return null; // unknown type: maybe a newer version of the app; ignore it
}

function parseQuote(value: unknown): ReplyQuote | null {
  if (!isObject(value)) return null;
  const { id, from, text } = value;
  if (!isString(id, 1, 100) || !isString(from, 1, MAX_NAME_LENGTH) || !isString(text, 1, MAX_QUOTE_LENGTH)) return null;
  return { id, from, text };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isString(v: unknown, min: number, max: number): v is string {
  return typeof v === 'string' && v.length >= min && v.length <= max;
}
