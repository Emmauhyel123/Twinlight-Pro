import { GoogleGenAI } from '@google/genai';

const CUPID_MODEL = 'gemini-helium';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Cupid AI needs a GEMINI_API_KEY configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface CupidContext {
  userName: string;
  userPetName: string;
  partnerName: string;
  partnerPetName: string;
  daysTogether?: number | null;
}

function buildCoupleHeader(ctx: CupidContext): string {
  const days = ctx.daysTogether ? ` They have been together ${ctx.daysTogether} days.` : '';
  return `You are Cupid, the warm, poetic, playful AI relationship companion inside Twinlight, a private space for couples. The user is ${ctx.userName} (pet name: "${ctx.userPetName}") and their partner is ${ctx.partnerName} (pet name: "${ctx.partnerPetName}").${days} Keep replies heartfelt, natural, affectionate, never cheesy or overly verbose, and avoid any technical/AI jargon.`;
}

export async function askCupidChat(
  ctx: CupidContext,
  history: Array<{ role: 'user' | 'model'; text: string }>,
  userMessage: string
): Promise<string> {
  const ai = getGeminiClient();
  const safeMessage = userMessage.trim().slice(0, 1200);
  if (!safeMessage) throw new Error('Type a question or thought for Cupid first.');

  const trimmedHistory = history.slice(-8);
  const input = [
    ...trimmedHistory.map((turn) =>
      turn.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: turn.text.slice(0, 1200) }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: turn.text.slice(0, 1600) }] }
    ),
    { type: 'user_input' as const, content: [{ type: 'text' as const, text: safeMessage }] },
  ];

  const interaction = await ai.interactions.create({
    model: CUPID_MODEL,
    system_instruction: `${buildCoupleHeader(ctx)} Reply in 2 to 5 warm sentences unless they ask for a letter, list, or plan.`,
    input,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Cupid returned an empty response. Please try again.');
  }
  return text;
}

export async function generateCupidLoveLetter(
  ctx: CupidContext,
  tone: string,
  occasion: string,
  details: string
): Promise<string> {
  const ai = getGeminiClient();
  const cleanTone = tone.trim().slice(0, 40) || 'Heartfelt';
  const cleanOccasion = occasion.trim().slice(0, 80) || 'Just because';
  const cleanDetails = details.trim().slice(0, 500);

  const prompt = `Write a ${cleanTone} love letter from ${ctx.userName} to ${ctx.partnerName} (pet name: "${ctx.partnerPetName}"). Occasion: ${cleanOccasion}.${cleanDetails ? ` Personal details to weave in: ${cleanDetails}` : ''} Keep it intimate, vivid, 120–220 words, ready to send directly (no quotes or meta commentary around the letter).`;

  const interaction = await ai.interactions.create({
    model: CUPID_MODEL,
    system_instruction: buildCoupleHeader(ctx),
    input: prompt,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Cupid could not draft the letter right now.');
  }
  return text;
}

export interface CupidDatePlan {
  title: string;
  vibe: string;
  summary: string;
  steps: string[];
  playlistTip: string;
  sweetTwist: string;
}

export async function generateCupidDatePlan(
  ctx: CupidContext,
  setting: string,
  budget: string,
  extra: string
): Promise<CupidDatePlan> {
  const ai = getGeminiClient();
  const prompt = `Plan a sweet, memorable date night for ${ctx.userName} and ${ctx.partnerName}. Setting: ${setting || 'Cozy at home'}. Budget: ${budget || 'Free or low-cost'}.${extra ? ` Extra wishes: ${extra}` : ''} Make every step concrete and romantic.`;

  const interaction = await ai.interactions.create({
    model: CUPID_MODEL,
    system_instruction: buildCoupleHeader(ctx),
    input: prompt,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          vibe: { type: 'string' },
          summary: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          playlistTip: { type: 'string' },
          sweetTwist: { type: 'string' },
        },
        required: ['title', 'vibe', 'summary', 'steps', 'playlistTip', 'sweetTwist'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Cupid could not create a date plan right now.');
  return JSON.parse(raw) as CupidDatePlan;
}

export async function generateCupidSparks(
  ctx: CupidContext,
  category: string
): Promise<string[]> {
  const ai = getGeminiClient();
  const cleanCat = category.trim().slice(0, 50) || 'sweet texts';
  const prompt = `Give exactly 5 short, irresistible, ready-to-send "${cleanCat}" messages or prompts for ${ctx.userName} to send ${ctx.partnerName} (pet name: "${ctx.partnerPetName}"). Each should be 1–2 sentences max, natural and warm.`;

  const interaction = await ai.interactions.create({
    model: CUPID_MODEL,
    system_instruction: buildCoupleHeader(ctx),
    input: prompt,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sparks: { type: 'array', items: { type: 'string' } },
        },
        required: ['sparks'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Cupid could not spark ideas right now.');
  const parsed = JSON.parse(raw) as { sparks?: unknown };
  if (!Array.isArray(parsed.sparks)) throw new Error('Unexpected response format from Cupid.');
  return parsed.sparks.map((s) => String(s).trim()).filter(Boolean).slice(0, 5);
}
