import { z } from 'zod';

export * from './config';

export const listingTypes = ['store_held', 'maker_held', 'made_for_you', 'commission'] as const;
export const trustLabels = ['community_story', 'maker_confirmed', 'official_karigar_partner'] as const;
export const languages = ['en', 'hi'] as const;
export const phone = z.string().regex(/^\+91[6-9][0-9]{9}$/);
export const pincode = z.string().regex(/^[1-9][0-9]{5}$/);
export const password = z.string().min(10).max(128);
export const registration = z.object({
  email: z.email().max(254), password, phone_e164: phone,
  display_name: z.string().trim().min(1).max(120),
  preferred_language: z.enum(languages).default('en'),
}).strict();
export const shipTo = z.object({
  name: z.string().trim().min(1).max(120), phone_e164: phone,
  line1: z.string().trim().min(4).max(200), line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(100), pincode,
}).strict();
export const placeOrder = z.object({
  listing_id: z.uuid(), ship_to: shipTo,
  choices: z.record(z.string(), z.string()).optional(),
  quantity: z.number().int().positive().optional(),
  requested_date: z.iso.date().optional(), note: z.string().max(1000).optional(),
}).strict();
export const callStatuses = ['scheduled', 'ringing', 'in_conversation', 'done', 'failed', 'abandoned'] as const;
export const callResults = ['accepted', 'declined', 'callback_requested', 'question', 'proposal_spoken', 'keypad_approval', 'voice_approval', 'no_answer', 'busy'] as const;
export const callEvents = ['dial', 'answered', 'completed', 'no_answer', 'busy', 'retry', 'cap_reached', 'opt_out'] as const;
export type CallStatus = typeof callStatuses[number];
export type CallEvent = typeof callEvents[number];
export const callTransitions: Record<CallStatus, Partial<Record<CallEvent, CallStatus>>> = {
  scheduled: { dial: 'ringing', opt_out: 'abandoned' },
  ringing: { answered: 'in_conversation', no_answer: 'failed', busy: 'failed' },
  in_conversation: { completed: 'done' },
  done: {},
  failed: { retry: 'scheduled', cap_reached: 'abandoned' },
  abandoned: {},
};
export const callKeypad = { '1': 'accepted', '2': 'declined', '3': 'callback_requested', '4': 'question', '8': 'spoken_reply', '9': 'repeat', '0': 'speak_to_person' } as const;
export const orderTransitions = {
  store_held: {
    reserved: ['paid', 'cancelled'], paid: ['preparing', 'cancelled'], preparing: ['packed', 'cancelled'],
    packed: ['shipped'], shipped: ['delivered', 'exception'], delivered: ['disputed'],
  },
  maker_held: {
    availability_pending: ['awaiting_payment', 'cancelled'], awaiting_payment: ['paid', 'cancelled'],
    paid: ['awaiting_collection', 'packed'], awaiting_collection: ['packed'], packed: ['shipped'],
    shipped: ['delivered', 'exception'], delivered: ['disputed'],
  },
  made_for_you: {
    spec_submitted: ['awaiting_maker_acceptance'],
    awaiting_maker_acceptance: ['accepted_payment_due', 'declined', 'timed_out', 'cancelled'],
    accepted_payment_due: ['in_production', 'expired', 'cancelled'],
    in_production: ['awaiting_revision_approvals', 'packed', 'cancelled'], awaiting_revision_approvals: ['in_production'],
    packed: ['shipped'], shipped: ['delivered', 'exception'], delivered: ['disputed'],
  },
} as const;

export type ListingType = typeof listingTypes[number];
export interface ListingCard {
  id: string;
  title: string;
  description: string;
  listing_type: ListingType;
  price_paise: number;
  maker_name: string;
  region: string;
  image_url: string | null;
  display_state: 'available' | 'temporarily_pending' | 'sold' | 'unavailable';
  custody_statement: string;
  options: { code: string; label: string; required: boolean; values: { code: string; label: string; price_delta_paise: number }[] }[] | null;
}

export interface StoryCard {
  id: string;
  title: string;
  body: string;
  maker_credit_name: string | null;
  approx_place: string | null;
  trust_label: 'community_story' | 'maker_confirmed';
  image_url: string | null;
}
